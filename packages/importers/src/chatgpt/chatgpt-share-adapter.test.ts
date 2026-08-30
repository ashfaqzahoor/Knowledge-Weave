import { readFile } from "node:fs/promises";

import { describe, expect, it, vi } from "vitest";

import type { ImporterError } from "../core/errors.js";
import {
  importChatGptSharedConversation,
  MAX_SHARED_RESPONSE_BYTES,
} from "./chatgpt-share-adapter.js";
import {
  isChatGptShareUrl,
  isPublicNetworkAddress,
  validateChatGptShareUrl,
} from "./chatgpt-share-url.js";

const sharedUrl = "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc";

async function fixtureText(): Promise<string> {
  return readFile(new URL("./fixtures/public-share.json", import.meta.url), "utf8");
}

describe("ChatGPT shared URL security", () => {
  it("detects only exact HTTPS ChatGPT share links", () => {
    expect(isChatGptShareUrl(sharedUrl)).toBe(true);
    expect(isChatGptShareUrl(sharedUrl.replace("chatgpt.com", "chat.openai.com"))).toBe(true);
    expect(isChatGptShareUrl("http://chatgpt.com/share/1234567890123456")).toBe(false);
    expect(isChatGptShareUrl("https://chatgpt.com.evil.test/share/1234567890123456")).toBe(false);
    expect(isChatGptShareUrl("https://chatgpt.com/share/short")).toBe(false);
    expect(isChatGptShareUrl("https://user@chatgpt.com/share/1234567890123456")).toBe(false);
  });

  it("canonicalizes legacy links and derives a fixed provider endpoint", () => {
    expect(
      validateChatGptShareUrl(
        "https://chat.openai.com/share/12345678-1234-4234-9234-123456789abc?tracking=removed",
      ),
    ).toEqual({
      shareId: "12345678-1234-4234-9234-123456789abc",
      sourceUrl: sharedUrl,
      fetchUrl: "https://chatgpt.com/backend-api/share/12345678-1234-4234-9234-123456789abc",
    });
  });

  it("classifies public and non-public DNS answers", () => {
    expect(isPublicNetworkAddress("104.18.37.228")).toBe(true);
    expect(isPublicNetworkAddress("2606:4700::6812:25e4")).toBe(true);
    for (const blocked of [
      "127.0.0.1",
      "10.1.2.3",
      "169.254.169.254",
      "192.168.1.1",
      "::1",
      "fc00::1",
      "fe80::1",
      "::ffff:127.0.0.1",
    ]) {
      expect(isPublicNetworkAddress(blocked), blocked).toBe(false);
    }
  });
});

describe("importChatGptSharedConversation", () => {
  it("resolves the allowlisted host, fetches without redirects, and parses the fixture", async () => {
    const body = await fixtureText();
    const fetchMock = vi.fn(() =>
      Promise.resolve(
        new Response(body, {
          headers: { "content-type": "application/json; charset=utf-8" },
        }),
      ),
    );
    const result = await importChatGptSharedConversation(sharedUrl, {
      fetch: fetchMock,
      resolve: () => Promise.resolve([{ address: "104.18.37.228", family: 4 }]),
    });
    expect(result.messages).toHaveLength(4);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://chatgpt.com/backend-api/share/12345678-1234-4234-9234-123456789abc",
      expect.objectContaining({ method: "GET", redirect: "error" }),
    );
  });

  it("blocks private DNS answers before any request is made", async () => {
    const fetchMock = vi.fn();
    await expect(
      importChatGptSharedConversation(sharedUrl, {
        fetch: fetchMock,
        resolve: () => Promise.resolve([{ address: "127.0.0.1", family: 4 }]),
      }),
    ).rejects.toMatchObject({ code: "SHARED_URL_DNS_BLOCKED" } satisfies Partial<ImporterError>);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects oversized responses from headers before reading the body", async () => {
    await expect(
      importChatGptSharedConversation(sharedUrl, {
        fetch: () =>
          Promise.resolve(
            new Response("{}", {
              headers: {
                "content-type": "application/json",
                "content-length": String(MAX_SHARED_RESPONSE_BYTES + 1),
              },
            }),
          ),
        resolve: () => Promise.resolve([{ address: "104.18.37.228", family: 4 }]),
      }),
    ).rejects.toMatchObject({
      code: "SHARED_URL_RESPONSE_TOO_LARGE",
    } satisfies Partial<ImporterError>);
  });
});
