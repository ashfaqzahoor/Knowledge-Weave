import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { ImporterError } from "../core/errors.js";
import { parseChatGptSharePayload } from "./chatgpt-share-parser.js";

async function fixture(): Promise<unknown> {
  return JSON.parse(
    await readFile(new URL("./fixtures/public-share.json", import.meta.url), "utf8"),
  ) as unknown;
}

describe("parseChatGptSharePayload", () => {
  it("normalizes the active ChatGPT branch from a provider fixture", async () => {
    const result = parseChatGptSharePayload({
      value: await fixture(),
      shareId: "12345678-1234-4234-9234-123456789abc",
      sourceUrl: "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
    });
    expect(result).toMatchObject({
      provider: "CHATGPT",
      externalId: "12345678-1234-4234-9234-123456789abc",
      title: "Designing secure API authentication",
      createdAt: "2025-01-01T00:00:00.000Z",
      metadata: {
        sourceKind: "shared-link",
        providerConversationId: "provider-conversation-42",
      },
    });
    expect(result.messages.map(({ role, content }) => ({ role, content }))).toEqual([
      {
        role: "user",
        content: "How should JWT authentication and OAuth authorization work together?",
      },
      {
        role: "assistant",
        content:
          "Use OAuth for delegated authorization and short-lived signed JWTs for API sessions.",
      },
      { role: "user", content: "Where does Redis caching fit?" },
      {
        role: "assistant",
        content: "Redis can cache authorization lookups and revocation state with bounded TTLs.",
      },
    ]);
    expect(result.messages.some((message) => message.content.includes("inactive branch"))).toBe(
      false,
    );
    expect(result.messages.every((message) => message.contentHash.length === 64)).toBe(true);
    expect(result.conversationHash).toHaveLength(64);
  });

  it("fails safely when the provider response shape changes", () => {
    try {
      parseChatGptSharePayload({
        value: { title: "No mapping" },
        shareId: "12345678-1234-4234-9234-123456789abc",
        sourceUrl: "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
      });
      throw new Error("Expected an invalid provider response to be rejected.");
    } catch (error) {
      expect(error).toBeInstanceOf(ImporterError);
      if (!(error instanceof ImporterError)) throw error;
      expect(error.code).toBe("CHATGPT_RESPONSE_INVALID");
    }
  });
});
