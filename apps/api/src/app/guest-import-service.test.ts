import { readFile } from "node:fs/promises";

import type { SharedConversationDependencies } from "@conversation-knowledge/importers";
import { describe, expect, it } from "vitest";

import { GuestImportService } from "./guest-import-service.js";

async function sharedDependencies(): Promise<SharedConversationDependencies> {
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

describe("GuestImportService", () => {
  it("returns automatic file analysis without requiring a persistence repository", async () => {
    const result = await new GuestImportService().importFile({
      fileName: "event-systems.txt",
      mediaType: "text/plain",
      bytes: new TextEncoder().encode(
        "User: Explain event sourcing and message queues.\nAssistant: Event sourcing records state changes as events, while message queues distribute asynchronous work.",
      ),
    });

    expect(result).toMatchObject({
      kind: "FILE",
      format: "text",
      messageCount: 2,
    });
    expect(result.conceptCount).toBeGreaterThan(0);
    expect(result.analysis.nodes).toHaveLength(result.conceptCount);
    expect(result.analysis.messages.map((message) => message.excerpt).join(" ")).toContain(
      "event sourcing",
    );
  });

  it.each([
    [
      "ChatGPT",
      "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
      "CHATGPT",
      "Designing secure API authentication",
    ],
    [
      "Claude",
      "https://claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651",
      "CLAUDE",
      "Designing resilient Redis caching",
    ],
    [
      "Gemini",
      "https://gemini.google.com/share/2504d5041ca2",
      "GEMINI",
      "Designing event-driven backend systems",
    ],
  ] as const)(
    "returns fixture-backed %s analysis without creating an import job",
    async (_, url, provider, title) => {
      const service = new GuestImportService(await sharedDependencies());
      const result = await service.importUrl(url);

      expect(result).toMatchObject({
        kind: "URL",
        provider,
        title,
        messageCount: 4,
      });
      expect(result.analysis.concepts.some((concept) => concept.sources.length > 0)).toBe(true);
    },
  );
});
