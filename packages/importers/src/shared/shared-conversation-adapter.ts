import { importChatGptSharedConversation } from "../chatgpt/chatgpt-share-adapter.js";
import { isChatGptShareUrl } from "../chatgpt/chatgpt-share-url.js";
import { importClaudeSharedConversation } from "../claude/claude-share-adapter.js";
import { isClaudeShareUrl } from "../claude/claude-share-url.js";
import { ImporterError } from "../core/errors.js";
import type { NormalizedConversation } from "../core/types.js";
import { importGeminiSharedConversation } from "../gemini/gemini-share-adapter.js";
import { isGeminiShareUrl } from "../gemini/gemini-share-url.js";
import type { SharedFetchDependencies } from "./shared-response-fetch.js";

export interface SharedConversationDependencies {
  chatGpt?: SharedFetchDependencies;
  claude?: SharedFetchDependencies;
  gemini?: SharedFetchDependencies;
}

function parsedUrl(value: string): URL | undefined {
  try {
    return new URL(value.trim());
  } catch {
    return undefined;
  }
}

export async function importSharedConversation(
  sharedUrl: string,
  dependencies: SharedConversationDependencies = {},
): Promise<NormalizedConversation> {
  if (isChatGptShareUrl(sharedUrl)) {
    return importChatGptSharedConversation(sharedUrl, dependencies.chatGpt);
  }
  if (isClaudeShareUrl(sharedUrl)) {
    return importClaudeSharedConversation(sharedUrl, dependencies.claude);
  }
  if (isGeminiShareUrl(sharedUrl)) {
    return importGeminiSharedConversation(sharedUrl, dependencies.gemini);
  }
  const url = parsedUrl(sharedUrl);
  if (url === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid shared conversation link.");
  }
  throw new ImporterError(
    "SHARED_URL_UNSUPPORTED",
    "Only public ChatGPT, Claude, and Gemini shared conversation links are supported.",
  );
}
