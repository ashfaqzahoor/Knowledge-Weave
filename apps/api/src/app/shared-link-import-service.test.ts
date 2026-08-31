import { readFile } from "node:fs/promises";

import type {
  IncomingConversationCheckpoint,
  ImportJob,
  ImportRepository,
  PersistProcessedImportInput,
} from "@conversation-knowledge/database";
import { planIncrementalImport } from "@conversation-knowledge/database";
import type { SharedConversationDependencies } from "@conversation-knowledge/importers";
import { describe, expect, it, vi } from "vitest";

import { SharedLinkImportService } from "./shared-link-import-service.js";

const chatGptUrl = "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc";
const claudeUrl = "https://claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651";
const geminiUrl = "https://gemini.google.com/share/2504d5041ca2";

function job(provider: ImportJob["provider"], messageCount: number): ImportJob {
  const now = new Date();
  return {
    id: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
    workspaceId: "0ea0c474-f4bc-4fb5-af41-9181e9413370",
    knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
    conversationId: null,
    kind: "URL",
    provider,
    status: "COMPLETED",
    idempotencyKey: "key",
    sourceLabel: provider === "CLAUDE" ? claudeUrl : provider === "GEMINI" ? geminiUrl : chatGptUrl,
    messageCount,
    processedMessageCount: messageCount,
    errorCode: null,
    errorMessage: null,
    startedAt: now,
    completedAt: now,
    createdAt: now,
    updatedAt: now,
  };
}

async function dependencies(): Promise<SharedConversationDependencies> {
  const [chatGptBody, claudeBody, geminiBody] = await Promise.all([
    readFile(
      new URL(
        "../../../../packages/importers/src/chatgpt/fixtures/public-share.json",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../../../packages/importers/src/claude/fixtures/public-share.json",
        import.meta.url,
      ),
      "utf8",
    ),
    readFile(
      new URL(
        "../../../../packages/importers/src/gemini/fixtures/public-share.html",
        import.meta.url,
      ),
      "utf8",
    ),
  ]);
  const resolve = (): Promise<readonly { address: string; family: number }[]> =>
    Promise.resolve([{ address: "160.79.104.10", family: 4 }]);
  return {
    chatGpt: {
      fetch: () =>
        Promise.resolve(
          new Response(chatGptBody, { headers: { "content-type": "application/json" } }),
        ),
      resolve,
    },
    claude: {
      fetch: () =>
        Promise.resolve(
          new Response(claudeBody, { headers: { "content-type": "application/json" } }),
        ),
      resolve,
    },
    gemini: {
      fetch: () =>
        Promise.resolve(new Response(geminiBody, { headers: { "content-type": "text/html" } })),
      resolve,
    },
  };
}

function repositoryCapture(): {
  repository: ImportRepository;
  persisted: PersistProcessedImportInput[];
  started: { idempotencyKey: string }[];
} {
  const persisted: PersistProcessedImportInput[] = [];
  const started: { idempotencyKey: string }[] = [];
  const repository = {
    planIncremental: vi.fn(
      ({ conversations }: { conversations: readonly IncomingConversationCheckpoint[] }) =>
        Promise.resolve(planIncrementalImport(conversations, [])),
    ),
    start: vi.fn(
      (input: {
        provider: ImportJob["provider"];
        messageCount: number;
        idempotencyKey: string;
      }) => {
        started.push({ idempotencyKey: input.idempotencyKey });
        return Promise.resolve({ job: job(input.provider, input.messageCount), reused: false });
      },
    ),
    persistProcessed: vi.fn((input: PersistProcessedImportInput) => {
      persisted.push(input);
      const conversation = input.conversations[0];
      return Promise.resolve({
        job: job(conversation?.provider ?? "OTHER", conversation?.messages.length ?? 0),
        conversationCount: 1,
        conceptCount: input.concepts.length,
        suggestionCount: input.suggestions.length,
      });
    }),
    touchImportedConversations: vi.fn(() => Promise.resolve()),
    fail: vi.fn(() => Promise.resolve()),
  } as unknown as ImportRepository;
  return { repository, persisted, started };
}

describe("SharedLinkImportService", () => {
  it.each([
    ["ChatGPT", chatGptUrl, "CHATGPT", "Designing secure API authentication"],
    ["Claude", claudeUrl, "CLAUDE", "Designing resilient Redis caching"],
    ["Gemini", geminiUrl, "GEMINI", "Designing event-driven backend systems"],
  ] as const)(
    "stores and processes a normalized %s shared conversation",
    async (_, url, provider, title) => {
      const capture = repositoryCapture();
      const service = new SharedLinkImportService(capture.repository, await dependencies());

      const result = await service.importUrl({
        ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
        knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
        url,
      });

      expect(result).toMatchObject({
        provider,
        sourceUrl: url,
        title,
        messageCount: 4,
        processedMessageCount: 4,
        newMessageCount: 4,
        changedMessageCount: 0,
        unchangedMessageCount: 0,
        removedMessageCount: 0,
      });
      expect(capture.persisted).toHaveLength(1);
      expect(capture.persisted[0]?.conversations[0]).toMatchObject({
        provider,
        sourceUrl: url,
      });
      expect(capture.persisted[0]?.conversations[0]?.messages).toHaveLength(4);
    },
  );

  it("changes the URL import identity when the shared conversation content changes", async () => {
    const original = await readFile(
      new URL(
        "../../../../packages/importers/src/chatgpt/fixtures/public-share.json",
        import.meta.url,
      ),
      "utf8",
    );
    const updated = original.replace(
      "Redis can cache authorization lookups",
      "Redis can safely cache authorization lookups",
    );
    let body = original;
    const capture = repositoryCapture();
    const service = new SharedLinkImportService(capture.repository, {
      chatGpt: {
        fetch: () =>
          Promise.resolve(new Response(body, { headers: { "content-type": "application/json" } })),
        resolve: () => Promise.resolve([{ address: "160.79.104.10", family: 4 }]),
      },
    });

    await service.importUrl({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      url: chatGptUrl,
    });
    body = updated;
    await service.importUrl({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      url: chatGptUrl,
    });

    expect(capture.started).toHaveLength(2);
    expect(capture.started[0]?.idempotencyKey).not.toBe(capture.started[1]?.idempotencyKey);
  });
});
