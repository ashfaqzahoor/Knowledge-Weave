import { ImporterError } from "../core/errors.js";

const CLAUDE_HOST = "claude.ai";
const SHARE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

export interface ClaudeShareLocation {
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

export function isClaudeShareUrl(value: string): boolean {
  const url = parseUrl(value.trim());
  if (url === undefined) return false;
  const segments = url.pathname.split("/").filter(Boolean);
  return (
    url.protocol === "https:" &&
    url.hostname === CLAUDE_HOST &&
    url.username === "" &&
    url.password === "" &&
    url.port === "" &&
    segments.length === 2 &&
    segments[0] === "share" &&
    segments[1] !== undefined &&
    SHARE_ID.test(segments[1])
  );
}

export function validateClaudeShareUrl(value: string): ClaudeShareLocation {
  const trimmed = value.trim();
  const url = parseUrl(trimmed);
  if (url === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid Claude shared link.");
  }
  if (!isClaudeShareUrl(trimmed)) {
    throw new ImporterError(
      "SHARED_URL_UNSUPPORTED",
      "Only public Claude links beginning with https://claude.ai/share/ are supported.",
    );
  }
  const shareId = url.pathname.split("/")[2];
  if (shareId === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid Claude shared link.");
  }
  return {
    shareId,
    sourceUrl: `https://${CLAUDE_HOST}/share/${shareId}`,
    fetchUrl: `https://${CLAUDE_HOST}/api/chat_snapshots/${shareId}`,
  };
}
