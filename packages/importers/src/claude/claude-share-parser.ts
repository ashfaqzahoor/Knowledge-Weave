import { ImporterError } from "../core/errors.js";
import {
  ConversationProvider,
  type MessageRole,
  type NormalizedConversation,
  type NormalizedMessage,
} from "../core/types.js";
import { cleanMessageContent, cleanOptionalText } from "../normalization/clean-content.js";
import { hashConversation, hashMessage } from "../normalization/hash.js";

export const MAX_CLAUDE_SHARED_MESSAGES = 5_000;

interface JsonObject {
  [key: string]: unknown;
}

function objectValue(value: unknown): JsonObject | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function payloadObject(value: unknown): JsonObject {
  const root = objectValue(value);
  const candidates = [root, objectValue(root?.data), objectValue(root?.snapshot)];
  const payload = candidates.find((candidate) => Array.isArray(candidate?.chat_messages));
  if (payload === undefined) {
    throw new ImporterError(
      "CLAUDE_RESPONSE_INVALID",
      "Claude returned an unrecognized shared conversation format.",
    );
  }
  return payload;
}

export function extractClaudeShareFromHtml(html: string): unknown {
  const nextDataMatch =
    /<script\s+id="__NEXT_DATA__"\s+type="application\/json">([\s\S]*?)<\/script>/iu.exec(html);
  if (nextDataMatch?.[1]) {
    try {
      const parsed = JSON.parse(nextDataMatch[1]) as Record<string, unknown>;
      const pageProps = (parsed?.props as Record<string, unknown> | undefined)?.pageProps as
        | Record<string, unknown>
        | undefined;
      const data = pageProps?.snapshot ?? pageProps?.data ?? pageProps;
      if (data !== undefined && Array.isArray((data as Record<string, unknown>).chat_messages)) {
        return data;
      }
    } catch {
      // Continue to next extraction method
    }
  }

  const scriptMatches = html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu);
  for (const match of scriptMatches) {
    const scriptContent = match[1];
    if (scriptContent !== undefined && scriptContent.includes('"chat_messages"')) {
      const jsonCandidateMatch = /(\{.*"chat_messages"\s*:[\s\S]*\})/u.exec(scriptContent);
      if (jsonCandidateMatch?.[1]) {
        try {
          const parsed: unknown = JSON.parse(jsonCandidateMatch[1]);
          if (
            typeof parsed === "object" &&
            parsed !== null &&
            Array.isArray((parsed as Record<string, unknown>).chat_messages)
          ) {
            return parsed;
          }
        } catch {
          // ignore
        }
      }
    }
  }

  throw new ImporterError(
    "CLAUDE_RESPONSE_INVALID",
    "Claude public share page did not contain readable conversation data. Upload the conversation as JSON, Markdown, or TXT instead.",
  );
}

function dateString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toISOString();
}

function roleValue(value: unknown): MessageRole | undefined {
  if (value === "human" || value === "user") return "user";
  if (value === "assistant" || value === "system") return value;
  return undefined;
}

function contentBlockText(value: unknown): string[] {
  if (typeof value === "string") return [value];
  const block = objectValue(value);
  if (block === undefined) return [];
  const text = stringValue(block.text) ?? stringValue(block.content);
  return text === undefined ? [] : [text];
}

function messageText(message: JsonObject): string | undefined {
  const directText = cleanOptionalText(stringValue(message.text) ?? "");
  if (directText !== undefined) return directText;
  const content = message.content;
  if (typeof content === "string") return cleanOptionalText(content);
  if (!Array.isArray(content)) return undefined;
  return cleanOptionalText(content.flatMap(contentBlockText).join("\n"));
}

export function parseClaudeSharePayload(input: {
  value: unknown;
  shareId: string;
  sourceUrl: string;
}): NormalizedConversation {
  const payload = payloadObject(input.value);
  const rawMessages = payload.chat_messages as unknown[];
  if (rawMessages.length > MAX_CLAUDE_SHARED_MESSAGES) {
    throw new ImporterError(
      "MESSAGE_LIMIT_EXCEEDED",
      `A shared conversation may contain at most ${MAX_CLAUDE_SHARED_MESSAGES} messages.`,
    );
  }
  const messages: NormalizedMessage[] = [];
  for (const candidate of rawMessages) {
    const raw = objectValue(candidate);
    if (raw === undefined) continue;
    const role = roleValue(raw.sender ?? raw.role);
    const text = messageText(raw);
    if (role === undefined || text === undefined) continue;
    const content = cleanMessageContent(text);
    const index = messages.length;
    const externalId = stringValue(raw.uuid) ?? stringValue(raw.id);
    const createdAt = dateString(raw.created_at ?? raw.createdAt);
    const contentTypes = Array.isArray(raw.content)
      ? raw.content
          .map((block) => stringValue(objectValue(block)?.type))
          .filter((type): type is string => type !== undefined)
      : [];
    const model = stringValue(raw.model) ?? stringValue(raw.model_slug);
    messages.push({
      ...(externalId === undefined ? {} : { externalId }),
      index,
      role,
      content,
      contentHash: hashMessage({
        provider: ConversationProvider.Claude,
        conversationExternalId: input.shareId,
        role,
        index,
        content,
      }),
      ...(createdAt === undefined ? {} : { createdAt }),
      metadata: {
        ...(contentTypes.length === 0 ? {} : { contentTypes }),
        ...(model === undefined ? {} : { model }),
      },
    });
  }
  if (messages.length === 0) {
    throw new ImporterError(
      "CONVERSATION_EMPTY",
      "The Claude shared link contains no readable text messages.",
    );
  }
  const title = cleanOptionalText(
    stringValue(payload.snapshot_name) ?? stringValue(payload.title) ?? "",
  );
  const createdAt = dateString(payload.created_at ?? payload.createdAt);
  const updatedAt = dateString(payload.updated_at ?? payload.updatedAt);
  return {
    provider: ConversationProvider.Claude,
    externalId: input.shareId,
    ...(title === undefined ? {} : { title }),
    sourceUrl: input.sourceUrl,
    ...(createdAt === undefined ? {} : { createdAt }),
    messages,
    conversationHash: hashConversation({
      provider: ConversationProvider.Claude,
      externalId: input.shareId,
      title,
      messages,
    }),
    metadata: {
      sourceKind: "shared-link",
      shareId: input.shareId,
      ...(updatedAt === undefined ? {} : { snapshotUpdatedAt: updatedAt }),
    },
  };
}
