import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import type { ImporterError } from "../core/errors.js";
import { MAX_SHARED_RESPONSE_BYTES } from "../shared/shared-response-fetch.js";
import { importGeminiSharedConversation } from "./gemini-share-adapter.js";
import { isGeminiShareUrl, validateGeminiShareUrl } from "./gemini-share-url.js";

const canonicalUrl = "https://gemini.google.com/share/2504d5041ca2";
const legacyShortUrl = "https://g.co/gemini/share/2504d5041ca2";
const currentShortUrl = "https://share.gemini.google/FCFkT7WWwBVn";

async function fixtureText(): Promise<string> {
  return readFile(new URL("./fixtures/public-share.html", import.meta.url), "utf8");
}

describe("Gemini shared URL security", () => {
  it("detects only exact HTTPS Gemini share hosts and paths", () => {
    expect(isGeminiShareUrl(canonicalUrl)).toBe(true);
    expect(isGeminiShareUrl(legacyShortUrl)).toBe(true);
    expect(isGeminiShareUrl(currentShortUrl)).toBe(true);
    expect(isGeminiShareUrl("http://gemini.google.com/share/2504d5041ca2")).toBe(false);
    expect(isGeminiShareUrl("https://gemini.google.com.evil.test/share/2504d5041ca2")).toBe(false);
    expect(isGeminiShareUrl("https://gemini.google.com/share/short")).toBe(false);
    expect(isGeminiShareUrl("https://user@gemini.google.com/share/2504d5041ca2")).toBe(false);
  });

  it("canonicalizes g.co links without following their redirect", () => {
    expect(validateGeminiShareUrl(`${legacyShortUrl}?tracking=removed`)).toEqual({
      shareId: "2504d5041ca2",
      sourceUrl: canonicalUrl,
      fetchUrl: canonicalUrl,
      resolvesAlias: false,
    });
  });
});

describe("importGeminiSharedConversation", () => {
  it("fetches canonical HTML without redirects and parses the fixture", async () => {
    const body = await fixtureText();
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } }),
      ),
    );
    const result = await importGeminiSharedConversation(canonicalUrl, {
      fetch: fetchMock,
      resolve: () => Promise.resolve([{ address: "142.250.183.238", family: 4 }]),
    });
    expect(result).toMatchObject({ provider: "GEMINI", sourceUrl: canonicalUrl });
    expect(result.messages).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledWith(
      canonicalUrl,
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  });

  it("follows the current short host only after validating its canonical destination", async () => {
    const body = await fixtureText();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: canonicalUrl } }),
      )
      .mockResolvedValueOnce(
        new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } }),
      );
    const result = await importGeminiSharedConversation(currentShortUrl, {
      fetch: fetchMock,
      resolve: () => Promise.resolve([{ address: "142.250.183.238", family: 4 }]),
    });
    expect(result.sourceUrl).toBe(canonicalUrl);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      currentShortUrl,
      expect.objectContaining({ redirect: "manual" }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      canonicalUrl,
      expect.objectContaining({ redirect: "error" }),
    );
  });

  it("rejects a short-host redirect outside the canonical Gemini share path", async () => {
    await expect(
      importGeminiSharedConversation(currentShortUrl, {
        fetch: () =>
          Promise.resolve(
            new Response(null, {
              status: 302,
              headers: { location: "https://evil.test/steal" },
            }),
          ),
        resolve: () => Promise.resolve([{ address: "142.250.183.238", family: 4 }]),
      }),
    ).rejects.toMatchObject({ code: "GEMINI_RESPONSE_INVALID" } satisfies Partial<ImporterError>);
  });

  it("blocks private DNS answers before any request is made", async () => {
    const fetchMock = vi.fn();
    await expect(
      importGeminiSharedConversation(canonicalUrl, {
        fetch: fetchMock,
        resolve: () => Promise.resolve([{ address: "127.0.0.1", family: 4 }]),
      }),
    ).rejects.toMatchObject({ code: "SHARED_URL_DNS_BLOCKED" } satisfies Partial<ImporterError>);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects oversized HTML responses before reading their body", async () => {
    await expect(
      importGeminiSharedConversation(canonicalUrl, {
        fetch: () =>
          Promise.resolve(
            new Response("<html></html>", {
              headers: {
                "content-type": "text/html",
                "content-length": String(MAX_SHARED_RESPONSE_BYTES + 1),
              },
            }),
          ),
        resolve: () => Promise.resolve([{ address: "142.250.183.238", family: 4 }]),
      }),
    ).rejects.toMatchObject({
      code: "SHARED_URL_RESPONSE_TOO_LARGE",
    } satisfies Partial<ImporterError>);
  });
});
