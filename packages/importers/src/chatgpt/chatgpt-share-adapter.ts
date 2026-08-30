import { lookup } from "node:dns/promises";

import { ImporterError } from "../core/errors.js";
import type { NormalizedConversation } from "../core/types.js";
import { parseChatGptSharePayload } from "./chatgpt-share-parser.js";
import { isPublicNetworkAddress, validateChatGptShareUrl } from "./chatgpt-share-url.js";

export const MAX_SHARED_RESPONSE_BYTES = 2 * 1024 * 1024;

export interface ChatGptShareDependencies {
  fetch: typeof fetch;
  resolve: (hostname: string) => Promise<readonly { address: string; family: number }[]>;
}

const defaultDependencies: ChatGptShareDependencies = {
  fetch,
  resolve: (hostname) => lookup(hostname, { all: true, verbatim: true }),
};

async function readLimitedJson(response: Response): Promise<unknown> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_SHARED_RESPONSE_BYTES) {
    throw new ImporterError(
      "SHARED_URL_RESPONSE_TOO_LARGE",
      "The shared conversation is larger than the 2 MB import limit.",
    );
  }
  if (response.body === null) {
    throw new ImporterError("CHATGPT_RESPONSE_INVALID", "ChatGPT returned an empty response.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const result = await reader.read();
    if (result.done) break;
    size += result.value.byteLength;
    if (size > MAX_SHARED_RESPONSE_BYTES) {
      await reader.cancel();
      throw new ImporterError(
        "SHARED_URL_RESPONSE_TOO_LARGE",
        "The shared conversation is larger than the 2 MB import limit.",
      );
    }
    chunks.push(result.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
  } catch (error) {
    throw new ImporterError(
      "CHATGPT_RESPONSE_INVALID",
      "ChatGPT returned an unrecognized shared conversation format.",
      { cause: error },
    );
  }
}

export async function importChatGptSharedConversation(
  sharedUrl: string,
  dependencies: ChatGptShareDependencies = defaultDependencies,
): Promise<NormalizedConversation> {
  const location = validateChatGptShareUrl(sharedUrl);
  let addresses: readonly { address: string; family: number }[];
  try {
    addresses = await dependencies.resolve(new URL(location.fetchUrl).hostname);
  } catch (error) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      "The ChatGPT shared link could not be reached.",
      { cause: error },
    );
  }
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicNetworkAddress(address))) {
    throw new ImporterError(
      "SHARED_URL_DNS_BLOCKED",
      "The ChatGPT shared link resolved to a blocked network address.",
    );
  }
  let response: Response;
  try {
    response = await dependencies.fetch(location.fetchUrl, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      "The ChatGPT shared link could not be reached.",
      { cause: error },
    );
  }
  if (response.status === 404 || response.status === 401 || response.status === 403) {
    throw new ImporterError(
      "CHATGPT_SHARE_UNAVAILABLE",
      "This ChatGPT shared link is unavailable, private, or no longer shared.",
    );
  }
  if (!response.ok) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      "ChatGPT could not provide this shared conversation right now.",
    );
  }
  const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim();
  if (contentType !== "application/json") {
    throw new ImporterError(
      "CHATGPT_RESPONSE_INVALID",
      "ChatGPT returned an unrecognized shared conversation format.",
    );
  }
  let value: unknown;
  try {
    value = await readLimitedJson(response);
  } catch (error) {
    if (error instanceof ImporterError) throw error;
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      "The ChatGPT shared link response could not be read.",
      { cause: error },
    );
  }
  return parseChatGptSharePayload({
    value,
    shareId: location.shareId,
    sourceUrl: location.sourceUrl,
  });
}
