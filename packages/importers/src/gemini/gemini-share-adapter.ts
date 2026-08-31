import { ImporterError } from "../core/errors.js";
import type { NormalizedConversation } from "../core/types.js";
import {
  assertPublicSharedHost,
  defaultSharedFetchDependencies,
  fetchSharedText,
  type SharedFetchDependencies,
} from "../shared/shared-response-fetch.js";
import { parseGeminiShareHtml } from "./gemini-share-parser.js";
import {
  validateGeminiCanonicalRedirect,
  validateGeminiShareUrl,
  type GeminiShareLocation,
} from "./gemini-share-url.js";

export type GeminiShareDependencies = SharedFetchDependencies;

const request = (fetchUrl: string) => ({
  accept: "text/html,application/xhtml+xml",
  acceptedContentTypes: ["text/html", "application/xhtml+xml"],
  fetchUrl,
  providerName: "Gemini",
  responseInvalidCode: "GEMINI_RESPONSE_INVALID" as const,
  shareUnavailableCode: "GEMINI_SHARE_UNAVAILABLE" as const,
});

async function resolveCurrentAlias(
  location: GeminiShareLocation,
  dependencies: GeminiShareDependencies,
): Promise<GeminiShareLocation> {
  await assertPublicSharedHost(location.fetchUrl, "Gemini", dependencies);
  let response: Response;
  try {
    response = await dependencies.fetch(location.fetchUrl, {
      method: "GET",
      headers: { accept: "text/html,application/xhtml+xml" },
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    throw new ImporterError(
      "SHARED_URL_FETCH_FAILED",
      "The Gemini shared link could not be reached.",
      {
        cause: error,
      },
    );
  }
  if (response.status === 404 || response.status === 401 || response.status === 403) {
    throw new ImporterError(
      "GEMINI_SHARE_UNAVAILABLE",
      "This Gemini shared link is unavailable, private, or no longer shared.",
    );
  }
  if (![301, 302, 303, 307, 308].includes(response.status)) {
    throw new ImporterError(
      "GEMINI_RESPONSE_INVALID",
      "Gemini returned an unrecognized shared-link destination.",
    );
  }
  const redirectLocation = response.headers.get("location");
  if (redirectLocation === null) {
    throw new ImporterError(
      "GEMINI_RESPONSE_INVALID",
      "Gemini returned an unrecognized shared-link destination.",
    );
  }
  return validateGeminiCanonicalRedirect(redirectLocation);
}

export async function importGeminiSharedConversation(
  sharedUrl: string,
  suppliedDependencies?: GeminiShareDependencies,
): Promise<NormalizedConversation> {
  const dependencies = suppliedDependencies ?? defaultSharedFetchDependencies;
  const suppliedLocation = validateGeminiShareUrl(sharedUrl);
  const fetchLocation = suppliedLocation.resolvesAlias
    ? await resolveCurrentAlias(suppliedLocation, dependencies)
    : suppliedLocation;
  const html = await fetchSharedText(request(fetchLocation.fetchUrl), dependencies);
  return parseGeminiShareHtml({
    html,
    shareId: fetchLocation.shareId,
    sourceUrl: fetchLocation.sourceUrl,
  });
}
