import { ImporterError } from "../core/errors.js";
import {
  ConversationProvider,
  type MessageRole,
  type NormalizedConversation,
  type NormalizedMessage,
} from "../core/types.js";
import { cleanMessageContent, cleanOptionalText } from "../normalization/clean-content.js";
import { hashConversation, hashMessage } from "../normalization/hash.js";

export const MAX_GEMINI_SHARED_MESSAGES = 5_000;

const BLOCK_TAGS = new Set(["blockquote", "div", "h1", "h2", "h3", "h4", "h5", "h6", "p", "pre"]);
const IGNORED_TAGS = new Set([
  "button",
  "script",
  "source-footnote",
  "source-inline-chip",
  "sources-carousel-inline",
  "style",
  "template",
]);
const VOID_TAGS = new Set(["br", "hr", "img", "input", "link", "meta"]);

interface HtmlFrame {
  capture: boolean;
  ignored: boolean;
  tag: string;
}

function decodeHtmlEntities(value: string): string {
  const codePoint = (digits: string, radix: number): string => {
    const parsed = Number.parseInt(digits, radix);
    return Number.isInteger(parsed) && parsed >= 0 && parsed <= 0x10ffff
      ? String.fromCodePoint(parsed)
      : "�";
  };
  return value
    .replace(/&#(\d+);/gu, (_, digits: string) => codePoint(digits, 10))
    .replace(/&#x([0-9a-f]+);/giu, (_, digits: string) => codePoint(digits, 16))
    .replace(/&(amp|apos|gt|lt|nbsp|quot);/giu, (entity) => {
      const decoded: Record<string, string> = {
        "&amp;": "&",
        "&apos;": "'",
        "&gt;": ">",
        "&lt;": "<",
        "&nbsp;": " ",
        "&quot;": '"',
      };
      return decoded[entity.toLowerCase()] ?? entity;
    });
}

function classValue(token: string): string {
  const match = /\bclass\s*=\s*(?:"([^"]*)"|'([^']*)')/iu.exec(token);
  return match?.[1] ?? match?.[2] ?? "";
}

function elementId(token: string): string | undefined {
  const match = /\bid\s*=\s*(?:"([^"]+)"|'([^']+)')/iu.exec(token);
  return match?.[1] ?? match?.[2];
}

function elementBlocks(html: string, tagName: string): string[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const pattern = new RegExp(`<${escaped}\\b[\\s\\S]*?<\\/${escaped}\\s*>`, "giu");
  return [...html.matchAll(pattern)].map(([block]) => block);
}

function normalizedHtmlText(html: string, preferredClass?: string): string | undefined {
  const hasPreferredClass =
    preferredClass !== undefined &&
    new RegExp(`\\bclass\\s*=\\s*["'][^"']*\\b${preferredClass}\\b`, "iu").test(html);
  const tokens = html.match(/<!--[\s\S]*?-->|<![^>]*>|<\/?[a-z][^>]*>|[^<]+/giu) ?? [];
  const stack: HtmlFrame[] = [];
  const output: string[] = [];
  for (const token of tokens) {
    if (!token.startsWith("<")) {
      const frame = stack.at(-1);
      if (frame?.capture === true && !frame.ignored) {
        const decoded = decodeHtmlEntities(token);
        output.push(
          stack.some(({ tag }) => tag === "pre") ? decoded : decoded.replace(/\s+/gu, " "),
        );
      }
      continue;
    }
    const tagMatch = /^<\/?\s*([a-z][\w:-]*)/iu.exec(token);
    if (tagMatch === null) continue;
    const tag = tagMatch[1]?.toLowerCase() ?? "";
    if (token.startsWith("</")) {
      const frame = stack.pop();
      if (frame?.capture === true && !frame.ignored && BLOCK_TAGS.has(frame.tag)) output.push("\n");
      continue;
    }
    const parent = stack.at(-1);
    const classes = classValue(token).split(/\s+/u);
    const capture =
      hasPreferredClass === false ||
      parent?.capture === true ||
      (preferredClass !== undefined && classes.includes(preferredClass));
    const ignored =
      parent?.ignored === true ||
      IGNORED_TAGS.has(tag) ||
      classes.includes("cdk-visually-hidden") ||
      /\bhidden(?:\s|=|>)/iu.test(token);
    if (capture && !ignored) {
      if (tag === "br") output.push("\n");
      if (tag === "li") output.push("\n- ");
      if (BLOCK_TAGS.has(tag)) output.push("\n");
    }
    if (!token.endsWith("/>") && !VOID_TAGS.has(tag)) {
      stack.push({ capture, ignored, tag });
    }
  }
  return cleanOptionalText(
    output
      .join("")
      .replace(/[\t ]+/gu, " ")
      .replace(/ *\n */gu, "\n")
      .replace(/\n{3,}/gu, "\n\n"),
  );
}

function turnId(turnHtml: string, turnIndex: number): string {
  const openingTag = /^<share-turn-viewer\b[^>]*>/iu.exec(turnHtml)?.[0] ?? "";
  return elementId(openingTag) ?? `turn-${turnIndex + 1}`;
}

export function parseGeminiShareHtml(input: {
  html: string;
  shareId: string;
  sourceUrl: string;
}): NormalizedConversation {
  let turns = elementBlocks(input.html, "share-turn-viewer");
  if (turns.length === 0) {
    turns = elementBlocks(input.html, "conversation-turn");
  }

  const rawMessages: {
    externalId: string;
    role: MessageRole;
    content: string;
    turnIndex: number;
  }[] = [];

  if (turns.length > 0) {
    for (const [turnIndex, turn] of turns.entries()) {
      const id = turnId(turn, turnIndex);
      const userHtml =
        elementBlocks(turn, "user-query")[0] ??
        elementBlocks(turn, "div").find(
          (d) => d.includes("query-text-line") || d.includes("user-query"),
        );
      const responseHtml =
        elementBlocks(turn, "response-container")[0] ??
        elementBlocks(turn, "div").find(
          (d) => d.includes("markdown-main-panel") || d.includes("model-response"),
        );
      const userText =
        userHtml === undefined
          ? undefined
          : (normalizedHtmlText(userHtml, "query-text-line") ?? normalizedHtmlText(userHtml));
      const responseText =
        responseHtml === undefined
          ? undefined
          : (normalizedHtmlText(responseHtml, "markdown-main-panel") ??
            normalizedHtmlText(responseHtml));
      if (userText !== undefined) {
        rawMessages.push({ externalId: `${id}:user`, role: "user", content: userText, turnIndex });
      }
      if (responseText !== undefined) {
        rawMessages.push({
          externalId: `${id}:assistant`,
          role: "assistant",
          content: responseText,
          turnIndex,
        });
      }
    }
  }

  if (rawMessages.length === 0) {
    const callbackMatch =
      /AF_initDataCallback\s*\(\s*\{[\s\S]*?data:\s*(\[[\s\S]*?\])\s*,\s*sideChannel/u.exec(
        input.html,
      );
    if (callbackMatch?.[1]) {
      try {
        const data: unknown = JSON.parse(callbackMatch[1]);
        const findTurns = (arr: unknown): void => {
          if (!Array.isArray(arr)) return;
          if (
            arr.length >= 2 &&
            typeof arr[0] === "string" &&
            typeof arr[1] === "string" &&
            arr[0].length > 1 &&
            arr[1].length > 1
          ) {
            const turnNum = Math.floor(rawMessages.length / 2) + 1;
            rawMessages.push({
              externalId: `turn-${turnNum}:user`,
              role: "user",
              content: arr[0],
              turnIndex: turnNum - 1,
            });
            rawMessages.push({
              externalId: `turn-${turnNum}:assistant`,
              role: "assistant",
              content: arr[1],
              turnIndex: turnNum - 1,
            });
            return;
          }
          for (const item of arr) {
            if (Array.isArray(item)) findTurns(item);
          }
        };
        findTurns(data);
      } catch {
        // ignore
      }
    }
  }
  if (rawMessages.length > MAX_GEMINI_SHARED_MESSAGES) {
    throw new ImporterError(
      "MESSAGE_LIMIT_EXCEEDED",
      `A shared conversation may contain at most ${MAX_GEMINI_SHARED_MESSAGES} messages.`,
    );
  }
  if (turns.length === 0 && rawMessages.length === 0) {
    throw new ImporterError(
      "GEMINI_RESPONSE_INVALID",
      "Gemini did not include importable conversation data. Upload the conversation as JSON, Markdown, or TXT instead.",
    );
  }
  if (rawMessages.length === 0) {
    throw new ImporterError(
      "CONVERSATION_EMPTY",
      "The Gemini shared link contains no readable text messages.",
    );
  }
  const messages: NormalizedMessage[] = rawMessages.map((message, index) => {
    const content = cleanMessageContent(message.content);
    return {
      externalId: message.externalId,
      index,
      role: message.role,
      content,
      contentHash: hashMessage({
        provider: ConversationProvider.Gemini,
        conversationExternalId: input.shareId,
        role: message.role,
        index,
        content,
      }),
      metadata: { turnIndex: message.turnIndex },
    };
  });
  const titleHtml = elementBlocks(input.html, "h1")[0];
  const title = titleHtml === undefined ? undefined : normalizedHtmlText(titleHtml);
  return {
    provider: ConversationProvider.Gemini,
    externalId: input.shareId,
    ...(title === undefined ? {} : { title }),
    sourceUrl: input.sourceUrl,
    messages,
    conversationHash: hashConversation({
      provider: ConversationProvider.Gemini,
      externalId: input.shareId,
      title,
      messages,
    }),
    metadata: { sourceKind: "shared-link", shareId: input.shareId },
  };
}
