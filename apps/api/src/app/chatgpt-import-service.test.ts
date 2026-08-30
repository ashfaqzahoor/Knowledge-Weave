import { readFile } from "node:fs/promises";

import type {
  ImportJob,
  ImportRepository,
  PersistProcessedImportInput,
} from "@conversation-knowledge/database";
import type { ChatGptShareDependencies } from "@conversation-knowledge/importers";
import { describe, expect, it, vi } from "vitest";

import { ChatGptImportService } from "./chatgpt-import-service.js";

const sharedUrl = "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc";

function job(status: ImportJob["status"]): ImportJob {
  const now = new Date();
  return {
    id: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
    workspaceId: "0ea0c474-f4bc-4fb5-af41-9181e9413370",
    knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
    conversationId: null,
    kind: "URL",
    provider: "CHATGPT",
    status,
    idempotencyKey: "key",
    sourceLabel: sharedUrl,
    messageCount: 4,
    processedMessageCount: status === "ANALYZING" ? 0 : 4,
    errorCode: null,
    errorMessage: null,
    startedAt: now,
    completedAt: status === "ANALYZING" ? null : now,
    createdAt: now,
    updatedAt: now,
  };
}

async function dependencies(): Promise<ChatGptShareDependencies> {
  const body = await readFile(
    new URL(
      "../../../../packages/importers/src/chatgpt/fixtures/public-share.json",
      import.meta.url,
    ),
    "utf8",
  );
  return {
    fetch: () =>
      Promise.resolve(new Response(body, { headers: { "content-type": "application/json" } })),
    resolve: () => Promise.resolve([{ address: "104.18.37.228", family: 4 }]),
  };
}

describe("ChatGptImportService", () => {
  it("stores and processes a normalized ChatGPT shared conversation as a URL job", async () => {
    let persistedInput: PersistProcessedImportInput | undefined;
    const start = vi.fn(() => Promise.resolve({ job: job("ANALYZING"), reused: false }));
    const repository = {
      start,
      persistProcessed: vi.fn((input: PersistProcessedImportInput) => {
        persistedInput = input;
        return Promise.resolve({
          job: job("COMPLETED"),
          conversationCount: 1,
          conceptCount: 4,
          suggestionCount: 0,
        });
      }),
      fail: vi.fn(() => Promise.resolve()),
    } as unknown as ImportRepository;
    const service = new ChatGptImportService(repository, await dependencies());

    const result = await service.importUrl({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      url: sharedUrl,
    });

    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "URL", provider: "CHATGPT", sourceLabel: sharedUrl }),
    );
    expect(result).toMatchObject({
      provider: "CHATGPT",
      sourceUrl: sharedUrl,
      title: "Designing secure API authentication",
      messageCount: 4,
      processedMessageCount: 4,
    });
    if (persistedInput === undefined) throw new Error("URL import input was not persisted.");
    expect(persistedInput.conversations[0]).toMatchObject({
      provider: "CHATGPT",
      externalId: "12345678-1234-4234-9234-123456789abc",
      sourceUrl: sharedUrl,
    });
    expect(persistedInput.conversations[0]?.messages).toHaveLength(4);
  });
});
