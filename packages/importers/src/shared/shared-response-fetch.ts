import { lookup } from "node:dns/promises";

import { ImporterError, type ImporterErrorCode } from "../core/errors.js";
import { isPublicNetworkAddress } from "./shared-url-security.js";

export const MAX_SHARED_RESPONSE_BYTES = 2 * 1024 * 1024;

export interface SharedFetchDependencies {
  fetch: typeof fetch;
  resolve: (hostname: string) => Promise<readonly { address: string; family: number }[]>;
}

export const defaultSharedFetchDependencies: SharedFetchDependencies = {
  fetch,
  resolve: (hostname) => lookup(hostname, { all: true, verbatim: true }),
};

export interface SharedResponseRequest {
  accept: string;
  acceptedContentTypes: readonly string[];
  fetchUrl: string;
  providerName: string;
  responseInvalidCode: ImporterErrorCode;
  shareUnavailableCode: ImporterErrorCode;
}

export async function assertPublicSharedHost(
  fetchUrl: string,
  providerName: string,
  dependencies: SharedFetchDependencies,
): Promise<void> {
  let addresses: readonly { address: string; family: number }[];
  try {
    addresses = await dependencies.resolve(new URL(fetchUrl).hostname);
  } catch (error) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      `The ${providerName} shared link could not be reached.`,
      { cause: error },
    );
  }
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicNetworkAddress(address))) {
    throw new ImporterError(
      "SHARED_URL_DNS_BLOCKED",
      `The ${providerName} shared link resolved to a blocked network address.`,
    );
  }
}

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Safari/537.36";

export const DEFAULT_SHARED_REQUEST_HEADERS: Record<string, string> = {
  "user-agent": BROWSER_USER_AGENT,
  "accept-language": "en-US,en;q=0.9",
  "sec-ch-ua": '"Not(A:Brand";v="99", "Google Chrome";v="133", "Chromium";v="133"',
  "sec-ch-ua-mobile": "?0",
  "sec-ch-ua-platform": '"Windows"',
  "sec-fetch-dest": "empty",
  "sec-fetch-mode": "cors",
  "sec-fetch-site": "cross-site",
};

export async function requestSharedResponse(
  request: SharedResponseRequest,
  dependencies: SharedFetchDependencies = defaultSharedFetchDependencies,
  redirect: RequestRedirect = "error",
): Promise<Response> {
  await assertPublicSharedHost(request.fetchUrl, request.providerName, dependencies);
  let response: Response;
  try {
    response = await dependencies.fetch(request.fetchUrl, {
      method: "GET",
      headers: {
        ...DEFAULT_SHARED_REQUEST_HEADERS,
        accept: request.accept,
      },
      redirect,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      `The ${request.providerName} shared link could not be reached.`,
      { cause: error },
    );
  }
  if (response.status === 404 || response.status === 401 || response.status === 403) {
    throw new ImporterError(
      request.shareUnavailableCode,
      `This ${request.providerName} shared link is unavailable, private, or no longer shared.`,
    );
  }
  if (!response.ok) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      `${request.providerName} could not provide this shared conversation right now.`,
    );
  }
  const contentType = response.headers.get("content-type")?.split(";", 1)[0]?.trim();
  if (contentType === undefined || !request.acceptedContentTypes.includes(contentType)) {
    throw new ImporterError(
      request.responseInvalidCode,
      `${request.providerName} returned an unrecognized shared conversation format.`,
    );
  }
  return response;
}

async function readLimitedBytes(
  response: Response,
  request: SharedResponseRequest,
): Promise<Uint8Array> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_SHARED_RESPONSE_BYTES) {
    throw new ImporterError(
      "SHARED_URL_RESPONSE_TOO_LARGE",
      "The shared conversation is larger than the 2 MB import limit.",
    );
  }
  if (response.body === null) {
    throw new ImporterError(
      request.responseInvalidCode,
      `${request.providerName} returned an empty response.`,
    );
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
  return bytes;
}

export async function fetchSharedText(
  request: SharedResponseRequest,
  dependencies: SharedFetchDependencies = defaultSharedFetchDependencies,
): Promise<string> {
  const response = await requestSharedResponse(request, dependencies);
  const bytes = await readLimitedBytes(response, request);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    throw new ImporterError(
      request.responseInvalidCode,
      `${request.providerName} returned an unrecognized shared conversation format.`,
      { cause: error },
    );
  }
}
