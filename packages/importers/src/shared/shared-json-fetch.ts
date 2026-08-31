import { ImporterError } from "../core/errors.js";
import {
  defaultSharedFetchDependencies,
  fetchSharedText,
  MAX_SHARED_RESPONSE_BYTES,
  type SharedFetchDependencies,
} from "./shared-response-fetch.js";

export { MAX_SHARED_RESPONSE_BYTES };
export type { SharedFetchDependencies };

interface SharedJsonRequest {
  fetchUrl: string;
  providerName: string;
  responseInvalidCode: "CHATGPT_RESPONSE_INVALID" | "CLAUDE_RESPONSE_INVALID";
  shareUnavailableCode: "CHATGPT_SHARE_UNAVAILABLE" | "CLAUDE_SHARE_UNAVAILABLE";
}

export async function fetchSharedJson(
  request: SharedJsonRequest,
  dependencies: SharedFetchDependencies = defaultSharedFetchDependencies,
): Promise<unknown> {
  const text = await fetchSharedText(
    {
      ...request,
      accept: "application/json",
      acceptedContentTypes: ["application/json"],
    },
    dependencies,
  );
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new ImporterError(
      request.responseInvalidCode,
      `${request.providerName} returned an unrecognized shared conversation format.`,
      { cause: error },
    );
  }
}
