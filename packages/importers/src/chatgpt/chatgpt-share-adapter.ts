import type { NormalizedConversation } from "../core/types.js";
import {
  fetchSharedJson,
  MAX_SHARED_RESPONSE_BYTES,
  type SharedFetchDependencies,
} from "../shared/shared-json-fetch.js";
import { fetchSharedText } from "../shared/shared-response-fetch.js";
import {
  extractChatGptShareFromHtml,
  parseChatGptSharePayload,
} from "./chatgpt-share-parser.js";
import { validateChatGptShareUrl } from "./chatgpt-share-url.js";

export { MAX_SHARED_RESPONSE_BYTES };
export type ChatGptShareDependencies = SharedFetchDependencies;

export async function importChatGptSharedConversation(
  sharedUrl: string,
  dependencies?: ChatGptShareDependencies,
): Promise<NormalizedConversation> {
  const location = validateChatGptShareUrl(sharedUrl);
  let value: unknown;
  try {
    value = await fetchSharedJson(
      {
        fetchUrl: location.fetchUrl,
        providerName: "ChatGPT",
        responseInvalidCode: "CHATGPT_RESPONSE_INVALID",
        shareUnavailableCode: "CHATGPT_SHARE_UNAVAILABLE",
      },
      dependencies,
    );
  } catch (apiError) {
    // If backend-api fails (e.g. Cloudflare blocks direct API endpoints), fetch public share HTML
    try {
      const html = await fetchSharedText(
        {
          fetchUrl: location.sourceUrl,
          providerName: "ChatGPT",
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          acceptedContentTypes: ["text/html", "application/xhtml+xml"],
          responseInvalidCode: "CHATGPT_RESPONSE_INVALID",
          shareUnavailableCode: "CHATGPT_SHARE_UNAVAILABLE",
        },
        dependencies,
      );
      value = extractChatGptShareFromHtml(html);
    } catch {
      throw apiError;
    }
  }

  return parseChatGptSharePayload({
    value,
    shareId: location.shareId,
    sourceUrl: location.sourceUrl,
  });
}
