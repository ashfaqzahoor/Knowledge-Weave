import { ImporterError } from "../core/errors.js";

const CANONICAL_HOST = "gemini.google.com";
const LEGACY_SHORT_HOST = "g.co";
const CURRENT_SHORT_HOST = "share.gemini.google";
const LEGACY_SHARE_ID = /^[a-z0-9]{6,64}$/iu;
const CURRENT_SHARE_ID = /^[a-z0-9_-]{8,128}$/iu;

export interface GeminiShareLocation {
  shareId: string;
  sourceUrl: string;
  fetchUrl: string;
  resolvesAlias: boolean;
}

function parseUrl(value: string): URL | undefined {
  try {
    return new URL(value);
  } catch {
    return undefined;
  }
}

function hasSafeAuthority(url: URL): boolean {
  return url.protocol === "https:" && url.username === "" && url.password === "" && url.port === "";
}

export function isGeminiShareUrl(value: string): boolean {
  const url = parseUrl(value.trim());
  if (url === undefined || !hasSafeAuthority(url)) return false;
  const segments = url.pathname.split("/").filter(Boolean);
  if (url.hostname === CANONICAL_HOST) {
    return (
      segments.length === 2 && segments[0] === "share" && LEGACY_SHARE_ID.test(segments[1] ?? "")
    );
  }
  if (url.hostname === LEGACY_SHORT_HOST) {
    return (
      segments.length === 3 &&
      segments[0] === "gemini" &&
      segments[1] === "share" &&
      LEGACY_SHARE_ID.test(segments[2] ?? "")
    );
  }
  return (
    url.hostname === CURRENT_SHORT_HOST &&
    segments.length === 1 &&
    CURRENT_SHARE_ID.test(segments[0] ?? "")
  );
}

export function validateGeminiShareUrl(value: string): GeminiShareLocation {
  const trimmed = value.trim();
  const url = parseUrl(trimmed);
  if (url === undefined) {
    throw new ImporterError("SHARED_URL_INVALID", "Enter a valid Gemini shared link.");
  }
  if (!isGeminiShareUrl(trimmed)) {
    throw new ImporterError(
      "SHARED_URL_UNSUPPORTED",
      "Only public Gemini links from g.co/gemini/share, gemini.google.com/share, or share.gemini.google are supported.",
    );
  }
  const segments = url.pathname.split("/").filter(Boolean);
  if (url.hostname === CURRENT_SHORT_HOST) {
    const shareId = segments[0] as string;
    const sourceUrl = `https://${CURRENT_SHORT_HOST}/${shareId}`;
    return { shareId, sourceUrl, fetchUrl: sourceUrl, resolvesAlias: true };
  }
  const shareId = segments.at(-1) as string;
  const sourceUrl = `https://${CANONICAL_HOST}/share/${shareId}`;
  return { shareId, sourceUrl, fetchUrl: sourceUrl, resolvesAlias: false };
}

export function validateGeminiCanonicalRedirect(value: string): GeminiShareLocation {
  const url = parseUrl(value);
  const segments = url?.pathname.split("/").filter(Boolean) ?? [];
  if (
    url === undefined ||
    !hasSafeAuthority(url) ||
    url.hostname !== CANONICAL_HOST ||
    segments.length !== 2 ||
    segments[0] !== "share" ||
    !LEGACY_SHARE_ID.test(segments[1] ?? "")
  ) {
    throw new ImporterError(
      "GEMINI_RESPONSE_INVALID",
      "Gemini returned an unsafe or unrecognized shared-link destination.",
    );
  }
  const shareId = segments[1] as string;
  const sourceUrl = `https://${CANONICAL_HOST}/share/${shareId}`;
  return { shareId, sourceUrl, fetchUrl: sourceUrl, resolvesAlias: false };
}
