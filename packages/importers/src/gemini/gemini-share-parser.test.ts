import { readFile } from "node:fs/promises";

import { describe, expect, it } from "vitest";

import { ImporterError } from "../core/errors.js";
import { parseGeminiShareHtml } from "./gemini-share-parser.js";

const shareId = "2504d5041ca2";
const sourceUrl = `https://gemini.google.com/share/${shareId}`;

async function fixture(): Promise<string> {
  return readFile(new URL("./fixtures/public-share.html", import.meta.url), "utf8");
}

describe("parseGeminiShareHtml", () => {
  it("normalizes ordered Gemini turns without UI or accessibility duplicates", async () => {
    const result = parseGeminiShareHtml({ html: await fixture(), shareId, sourceUrl });

    expect(result).toMatchObject({
      provider: "GEMINI",
      externalId: shareId,
      sourceUrl,
      title: "Designing event-driven backend systems",
      metadata: { sourceKind: "shared-link", shareId },
    });
    expect(result.messages.map(({ index, role, content }) => ({ index, role, content }))).toEqual([
      {
        index: 0,
        role: "user",
        content: "How should an API publish work to a message queue?",
      },
      {
        index: 1,
        role: "assistant",
        content:
          "Validate the request, save durable state, and publish an event after the transaction commits.",
      },
      { index: 2, role: "user", content: "Where should Redis caching fit?" },
      {
        index: 3,
        role: "assistant",
        content:
          "Use Redis for bounded cache acceleration, while the database remains the source of truth.",
      },
    ]);
    expect(result.messages.every((message) => message.contentHash.length === 64)).toBe(true);
    expect(result.conversationHash).toHaveLength(64);
  });

  it("gives an upload fallback when Gemini returns only its client shell", () => {
    expect(() =>
      parseGeminiShareHtml({ html: "<html><body></body></html>", shareId, sourceUrl }),
    ).toThrowError(ImporterError);
    try {
      parseGeminiShareHtml({ html: "<html><body></body></html>", shareId, sourceUrl });
    } catch (error) {
      expect(error).toBeInstanceOf(ImporterError);
      if (error instanceof ImporterError) {
        expect(error.code).toBe("GEMINI_RESPONSE_INVALID");
        expect(error.message).toContain("Upload the conversation");
      }
    }
  });
});
