import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import type { ImporterError } from "../core/errors.js";
import { MAX_SHARED_RESPONSE_BYTES } from "../shared/shared-json-fetch.js";
import { importClaudeSharedConversation } from "./claude-share-adapter.js";
import { isClaudeShareUrl, validateClaudeShareUrl } from "./claude-share-url.js";

const sharedUrl = "https://claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651";

async function fixtureText(): Promise<string> {
  return readFile(new URL("./fixtures/public-share.json", import.meta.url), "utf8");
}

describe("Claude shared URL security", () => {
  it("detects only exact HTTPS Claude share links", () => {
    expect(isClaudeShareUrl(sharedUrl)).toBe(true);
    expect(isClaudeShareUrl("http://claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651")).toBe(
      false,
    );
    expect(
      isClaudeShareUrl("https://claude.ai.evil.test/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651"),
    ).toBe(false);
    expect(isClaudeShareUrl("https://claude.ai/share/not-a-uuid")).toBe(false);
    expect(
      isClaudeShareUrl("https://user@claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651"),
    ).toBe(false);
  });

  it("removes tracking data and derives a fixed provider endpoint", () => {
    expect(validateClaudeShareUrl(`${sharedUrl}?tracking=removed`)).toEqual({
      shareId: "79f17c25-7c0a-4efa-8aa1-8d94b47e3651",
      sourceUrl: sharedUrl,
      fetchUrl: "https://claude.ai/api/chat_snapshots/79f17c25-7c0a-4efa-8aa1-8d94b47e3651",
    });
  });
});

describe("importClaudeSharedConversation", () => {
  it("resolves the allowlisted host, fetches without redirects, and parses the fixture", async () => {
    const body = await fixtureText();
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(body, { headers: { "content-type": "application/json; charset=utf-8" } }),
      ),
    );

    const result = await importClaudeSharedConversation(sharedUrl, {
      fetch: fetchMock,
      resolve: () => Promise.resolve([{ address: "160.79.104.10", family: 4 }]),
    });

    expect(result.provider).toBe("CLAUDE");
    expect(result.messages).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://claude.ai/api/chat_snapshots/79f17c25-7c0a-4efa-8aa1-8d94b47e3651",
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  });

  it("blocks private DNS answers before any request is made", async () => {
    const fetchMock = vi.fn();
    await expect(
      importClaudeSharedConversation(sharedUrl, {
        fetch: fetchMock,
        resolve: () => Promise.resolve([{ address: "169.254.169.254", family: 4 }]),
      }),
    ).rejects.toMatchObject({ code: "SHARED_URL_DNS_BLOCKED" } satisfies Partial<ImporterError>);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects oversized responses before reading their body", async () => {
    await expect(
      importClaudeSharedConversation(sharedUrl, {
        fetch: () =>
          Promise.resolve(
            new Response("{}", {
              headers: {
                "content-type": "application/json",
                "content-length": String(MAX_SHARED_RESPONSE_BYTES + 1),
              },
            }),
          ),
        resolve: () => Promise.resolve([{ address: "160.79.104.10", family: 4 }]),
      }),
    ).rejects.toMatchObject({
      code: "SHARED_URL_RESPONSE_TOO_LARGE",
    } satisfies Partial<ImporterError>);
  });
});
