import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { ImporterError } from "../core/errors.js";
import { parseClaudeSharePayload } from "./claude-share-parser.js";

const shareId = "79f17c25-7c0a-4efa-8aa1-8d94b47e3651";
const sourceUrl = `https://claude.ai/share/${shareId}`;

async function fixture(): Promise<unknown> {
  return JSON.parse(
    await readFile(new URL("./fixtures/public-share.json", import.meta.url), "utf8"),
  ) as unknown;
}

describe("parseClaudeSharePayload", () => {
  it("normalizes ordered Claude messages from a provider fixture", async () => {
    const result = parseClaudeSharePayload({ value: await fixture(), shareId, sourceUrl });

    expect(result).toMatchObject({
      provider: "CLAUDE",
      externalId: shareId,
      sourceUrl,
      title: "Designing resilient Redis caching",
      createdAt: "2025-02-01T10:00:00.000Z",
      metadata: {
        sourceKind: "shared-link",
        shareId,
        snapshotUpdatedAt: "2025-02-01T10:05:00.000Z",
      },
    });
    expect(result.messages.map(({ index, role, content }) => ({ index, role, content }))).toEqual([
      {
        index: 0,
        role: "user",
        content: "How should Redis TTL and persistence work in a backend caching layer?",
      },
      {
        index: 1,
        role: "assistant",
        content:
          "Use bounded TTLs for cache freshness and treat persistence as recovery support, not as the source of truth.",
      },
      {
        index: 2,
        role: "user",
        content: "How do replication and cache invalidation relate?",
      },
      {
        index: 3,
        role: "assistant",
        content:
          "Replication improves availability, while explicit invalidation prevents stale authorization and application data from surviving until TTL expiry.",
      },
    ]);
    expect(result.messages.every((message) => message.contentHash.length === 64)).toBe(true);
    expect(result.conversationHash).toHaveLength(64);
  });

  it("fails safely when the provider response shape changes", () => {
    expect(() =>
      parseClaudeSharePayload({ value: { snapshot_name: "No messages" }, shareId, sourceUrl }),
    ).toThrowError(ImporterError);
    try {
      parseClaudeSharePayload({ value: { snapshot_name: "No messages" }, shareId, sourceUrl });
    } catch (error) {
      expect(error).toMatchObject({ code: "CLAUDE_RESPONSE_INVALID" });
    }
  });
});
