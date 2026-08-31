import type { NormalizedConversation } from "../core/types.js";
import { fetchSharedJson, type SharedFetchDependencies } from "../shared/shared-json-fetch.js";
import { parseClaudeSharePayload } from "./claude-share-parser.js";
import { validateClaudeShareUrl } from "./claude-share-url.js";

export type ClaudeShareDependencies = SharedFetchDependencies;

export async function importClaudeSharedConversation(
  sharedUrl: string,
  dependencies?: ClaudeShareDependencies,
): Promise<NormalizedConversation> {
  const location = validateClaudeShareUrl(sharedUrl);
  const value = await fetchSharedJson(
    {
      fetchUrl: location.fetchUrl,
      providerName: "Claude",
      responseInvalidCode: "CLAUDE_RESPONSE_INVALID",
      shareUnavailableCode: "CLAUDE_SHARE_UNAVAILABLE",
    },
    dependencies,
  );
  return parseClaudeSharePayload({
    value,
    shareId: location.shareId,
    sourceUrl: location.sourceUrl,
  });
}
