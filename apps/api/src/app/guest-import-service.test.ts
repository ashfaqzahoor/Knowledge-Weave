import { readFile } from "node:fs/promises";

import type { ChatGptShareDependencies } from "@conversation-knowledge/importers";
import { describe, expect, it } from "vitest";

import { GuestImportService } from "./guest-import-service.js";

async function chatGptDependencies(): Promise<ChatGptShareDependencies> {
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

  it("returns fixture-backed ChatGPT analysis without creating an import job", async () => {
    const service = new GuestImportService(await chatGptDependencies());
    const result = await service.importUrl(
      "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
    );

    expect(result).toMatchObject({
      kind: "URL",
      provider: "CHATGPT",
      title: "Designing secure API authentication",
      messageCount: 4,
    });
    expect(result.analysis.concepts.some((concept) => concept.sources.length > 0)).toBe(true);
  });
});
