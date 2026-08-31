import { ImporterError } from "../core/errors.js";
export { isPublicNetworkAddress } from "../shared/shared-url-security.js";

const CHATGPT_HOSTS = new Set(["chatgpt.com", "chat.openai.com"]);
const SHARE_ID = /^[a-zA-Z0-9_-]{16,128}$/u;

export interface ChatGptShareLocation {
  shareId: string;
  sourceUrl: string;
  fetchUrl: string;
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

export function isChatGptShareUrl(value: string): boolean {
  const url = parseUrl(value.trim());
  if (url === undefined) return false;
  const segments = url.pathname.split("/").filter(Boolean);
  return (
    url.protocol === "https:" &&
    CHATGPT_HOSTS.has(url.hostname) &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    segments.length === 2 &&
    segments[0] === "share" &&
    segments[1] !== undefined &&
    SHARE_ID.test(segments[1])
  );
}

export function validateChatGptShareUrl(value: string): ChatGptShareLocation {
  const trimmed = value.trim();
  const url = parseUrl(trimmed);
  if (url === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid ChatGPT shared link.");
  }
  if (!isChatGptShareUrl(trimmed)) {
    throw new ImporterError(
      "SHARED_URL_UNSUPPORTED",
      "Only public ChatGPT links beginning with https://chatgpt.com/share/ are supported.",
    );
  }
  const shareId = url.pathname.split("/")[2];
  if (shareId === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid ChatGPT shared link.");
  }
  const canonicalHost = "chatgpt.com";
  return {
    shareId,
    sourceUrl: `https://${canonicalHost}/share/${shareId}`,
    fetchUrl: `https://${canonicalHost}/backend-api/share/${shareId}`,
  };
}
