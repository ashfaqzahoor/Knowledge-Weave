import { createHash } from "node:crypto";

const STOP_WORDS = new Set([
  "a",
  "about",
  "after",
  "again",
  "all",
  "also",
  "an",
  "and",
  "any",
  "are",
  "as",
  "at",
  "be",
  "because",
  "been",
  "before",
  "between",
  "both",
  "but",
  "by",
  "can",
  "could",
  "another",
  "always",
  "correct",
  "did",
  "do",
  "does",
  "explain",
  "fit",
  "for",
  "from",
  "function",
  "give",
  "had",
  "has",
  "have",
  "help",
  "how",
  "i",
  "if",
  "implement",
  "in",
  "include",
  "includes",
  "into",
  "is",
  "it",
  "its",
  "me",
  "more",
  "my",
  "neither",
  "no",
  "not",
  "keep",
  "must",
  "of",
  "on",
  "one",
  "or",
  "our",
  "remind",
  "says",
  "should",
  "so",
  "some",
  "teach",
  "than",
  "that",
  "the",
  "their",
  "them",
  "then",
  "these",
  "they",
  "this",
  "those",
  "to",
  "use",
  "used",
  "using",
  "want",
  "together",
  "treat",
  "was",
  "we",
  "what",
  "when",
  "where",
  "which",
  "while",
  "why",
  "will",
  "with",
  "work",
  "would",
  "write",
  "you",
  "your",
]);

export const TITLE_NOISE_WORDS = new Set([
  "action",
  "advice",
  "basic",
  "basics",
  "claim",
  "comparison",
  "conflict",
  "conflicting",
  "context",
  "continued",
  "conversation",
  "data",
  "decision",
  "different",
  "example",
  "flow",
  "inert",
  "injection",
  "intro",
  "introduction",
  "irrelevant",
  "item",
  "learn",
  "need",
  "possible",
  "project",
  "prompt",
  "reply",
  "revisited",
  "short",
  "small",
  "started",
  "storage",
  "structure",
  "talk",
  "text",
  "unfinished",
]);

function singularize(token: string): string {
  if (token.endsWith("ing") && token.length > 6) {
    const base = token.slice(0, -3);
    return base.endsWith("ch") ? `${base}e` : base;
  }

  if (token.endsWith("ies") && token.length > 5) {
    return `${token.slice(0, -3)}y`;
  }

  if (token.endsWith("s") && !token.endsWith("ss") && token.length > 4) {
    return token.slice(0, -1);
  }

  return token;
}

export function normalizeToken(token: string): string {
  return singularize(
    token
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll(/[’']/gu, "")
      .replaceAll(/[^\p{L}\p{N}]+/gu, ""),
  );
}

export function tokenize(value: string): string[] {
  return value
    .split(/[^\p{L}\p{N}]+/gu)
    .map(normalizeToken)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

export function termSet(value: string): Set<string> {
  return new Set(tokenize(value));
}

export function normalizeConceptName(value: string): string {
  return tokenize(value).join(" ");
}

export function titleCase(value: string): string {
  return value
    .split(/\s+/u)
    .filter(Boolean)
    .map((word) => {
      if (/^[A-Z][A-Z0-9-]*$/u.test(word)) {
        return word;
      }

      return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
    })
    .join(" ");
}

export function acronymFor(value: string): string | undefined {
  const words = value
    .split(/[^\p{L}\p{N}]+/gu)
    .map((word) => word.trim())
    .filter((word) => word.length > 0 && !STOP_WORDS.has(word.toLowerCase()));

  if (words.length < 2) {
    return undefined;
  }

  const acronym = words.map((word) => word.charAt(0).toUpperCase()).join("");
  return acronym.length >= 2 && acronym.length <= 10 ? acronym : undefined;
}

export function jaccard(left: ReadonlySet<string>, right: ReadonlySet<string>): number {
  if (left.size === 0 || right.size === 0) {
    return 0;
  }

  let intersection = 0;

  for (const term of left) {
    if (right.has(term)) {
      intersection += 1;
    }
  }

  return intersection / (left.size + right.size - intersection);
}

export function stableId(prefix: string, value: string): string {
  const slug = normalizeConceptName(value).replaceAll(" ", "-").slice(0, 48) || "item";
  const suffix = createHash("sha256").update(`${prefix}:${value}`).digest("hex").slice(0, 8);
  return `${prefix}-${slug}-${suffix}`;
}

export function roundScore(value: number): number {
  return Math.round(Math.max(0, Math.min(1, value)) * 10_000) / 10_000;
}
