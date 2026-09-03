import type { NormalizedConversation } from "../core/types.js";
import { fetchSharedJson, type SharedFetchDependencies } from "../shared/shared-json-fetch.js";
import { fetchSharedText } from "../shared/shared-response-fetch.js";
import {
  extractClaudeShareFromHtml,
  parseClaudeSharePayload,
} from "./claude-share-parser.js";
import { validateClaudeShareUrl } from "./claude-share-url.js";

export type ClaudeShareDependencies = SharedFetchDependencies;

export async function importClaudeSharedConversation(
  sharedUrl: string,
  dependencies?: ClaudeShareDependencies,
): Promise<NormalizedConversation> {
  const location = validateClaudeShareUrl(sharedUrl);
  let value: unknown;
  try {
    value = await fetchSharedJson(
      {
        fetchUrl: location.fetchUrl,
        providerName: "Claude",
        responseInvalidCode: "CLAUDE_RESPONSE_INVALID",
        shareUnavailableCode: "CLAUDE_SHARE_UNAVAILABLE",
      },
      dependencies,
    );
  } catch (apiError) {
    try {
      const html = await fetchSharedText(
        {
          fetchUrl: location.sourceUrl,
          providerName: "Claude",
          accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          acceptedContentTypes: ["text/html", "application/xhtml+xml"],
          responseInvalidCode: "CLAUDE_RESPONSE_INVALID",
          shareUnavailableCode: "CLAUDE_SHARE_UNAVAILABLE",
        },
        dependencies,
      );
      value = extractClaudeShareFromHtml(html);
    } catch {
      throw apiError;
    }
  }

  return parseClaudeSharePayload({
    value,
    shareId: location.shareId,
    sourceUrl: location.sourceUrl,
  });
}
