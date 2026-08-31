import type { NormalizedConversation } from "../core/types.js";
import {
  fetchSharedJson,
  MAX_SHARED_RESPONSE_BYTES,
  type SharedFetchDependencies,
} from "../shared/shared-json-fetch.js";
import { parseChatGptSharePayload } from "./chatgpt-share-parser.js";
import { validateChatGptShareUrl } from "./chatgpt-share-url.js";

export { MAX_SHARED_RESPONSE_BYTES };
export type ChatGptShareDependencies = SharedFetchDependencies;

export async function importChatGptSharedConversation(
  sharedUrl: string,
  dependencies?: ChatGptShareDependencies,
): Promise<NormalizedConversation> {
  const location = validateChatGptShareUrl(sharedUrl);
  const value = await fetchSharedJson(
    {
      fetchUrl: location.fetchUrl,
      providerName: "ChatGPT",
      responseInvalidCode: "CHATGPT_RESPONSE_INVALID",
      shareUnavailableCode: "CHATGPT_SHARE_UNAVAILABLE",
    },
    dependencies,
  );
  return parseChatGptSharePayload({
    value,
    shareId: location.shareId,
    sourceUrl: location.sourceUrl,
  });
}
