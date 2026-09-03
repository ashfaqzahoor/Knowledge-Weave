import { ImporterError } from "../core/errors.js";
import {
  ConversationProvider,
  type MessageRole,
  type NormalizedConversation,
  type NormalizedMessage,
} from "../core/types.js";
import { cleanMessageContent, cleanOptionalText } from "../normalization/clean-content.js";
import { hashConversation, hashMessage } from "../normalization/hash.js";

export const MAX_CHATGPT_SHARED_MESSAGES = 5_000;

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
  const candidates = [root, objectValue(root?.data), objectValue(root?.conversation)];
  const payload = candidates.find((candidate) => objectValue(candidate?.mapping) !== undefined);
  if (payload === undefined) {
    throw new ImporterError(
      "CHATGPT_RESPONSE_INVALID",
      "ChatGPT returned an unrecognized shared conversation format.",
    );
  }
  return payload;
}

export function extractChatGptShareFromHtml(html: string): unknown {
  const nextDataMatch =
    /<script\s+id="__NEXT_DATA__"\s+type="application\/json">([\s\S]*?)<\/script>/iu.exec(html);
  if (nextDataMatch?.[1]) {
    try {
      const parsed = JSON.parse(nextDataMatch[1]) as Record<string, unknown>;
      const pageProps = (parsed?.props as Record<string, unknown> | undefined)?.pageProps as
        | Record<string, unknown>
        | undefined;
      const data =
        pageProps?.serverResponse !== undefined &&
        typeof pageProps.serverResponse === "object" &&
        pageProps.serverResponse !== null
          ? (pageProps.serverResponse as Record<string, unknown>).data
          : (pageProps?.data ?? pageProps?.sharedConversation ?? pageProps);
      if (data !== undefined) return data;
    } catch {
      // Continue to next extraction method
    }
  }

  const scriptMatches = html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/giu);
  for (const match of scriptMatches) {
    const scriptContent = match[1];
    if (scriptContent !== undefined && scriptContent.includes('"mapping"')) {
      const jsonCandidateMatch = /(\{.*"mapping"\s*:[\s\S]*\})/u.exec(scriptContent);
      if (jsonCandidateMatch?.[1]) {
        try {
          return JSON.parse(jsonCandidateMatch[1]) as unknown;
        } catch {
          // ignore
        }
      }
    }
  }

  throw new ImporterError(
    "CHATGPT_RESPONSE_INVALID",
    "ChatGPT public share page did not contain readable conversation data. Upload the conversation as JSON, Markdown, or TXT instead.",
  );
}

function dateString(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value))
    return new Date(value * 1000).toISOString();
  if (typeof value !== "string") return undefined;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? undefined : new Date(timestamp).toISOString();
}

function messageText(message: JsonObject): string | undefined {
  const content = objectValue(message.content);
  const parts = Array.isArray(content?.parts) ? content.parts : [];
  const text = parts
    .flatMap((part) => {
      if (typeof part === "string") return [part];
      const item = objectValue(part);
      return typeof item?.text === "string" ? [item.text] : [];
    })
    .join("\n");
  return cleanOptionalText(text);
}

function roleValue(value: unknown): MessageRole | undefined {
  return value === "user" || value === "assistant" || value === "system" || value === "tool"
    ? value
    : undefined;
}

function activeBranch(mapping: JsonObject, currentNode: string): JsonObject[] {
  const branch: JsonObject[] = [];
  const visited = new Set<string>();
  let nodeId: string | undefined = currentNode;
  while (nodeId !== undefined) {
    if (visited.has(nodeId)) {
      throw new ImporterError(
        "CHATGPT_RESPONSE_INVALID",
        "The shared conversation contains a cycle.",
      );
    }
    visited.add(nodeId);
    const node = objectValue(mapping[nodeId]);
    if (node === undefined) {
      throw new ImporterError(
        "CHATGPT_RESPONSE_INVALID",
        "The shared conversation branch is incomplete.",
      );
    }
    branch.push(node);
    nodeId = stringValue(node.parent);
  }
  return branch.reverse();
}

export function parseChatGptSharePayload(input: {
  value: unknown;
  shareId: string;
  sourceUrl: string;
}): NormalizedConversation {
  const payload = payloadObject(input.value);
  const mapping = objectValue(payload.mapping);
  const currentNode = stringValue(payload.current_node);
  if (mapping === undefined || currentNode === undefined) {
    throw new ImporterError(
      "CHATGPT_RESPONSE_INVALID",
      "The shared conversation does not include an active message branch.",
    );
  }
  const rawMessages = activeBranch(mapping, currentNode)
    .map((node) => objectValue(node.message))
    .filter((message): message is JsonObject => message !== undefined);
  if (rawMessages.length > MAX_CHATGPT_SHARED_MESSAGES) {
    throw new ImporterError(
      "MESSAGE_LIMIT_EXCEEDED",
      `A shared conversation may contain at most ${MAX_CHATGPT_SHARED_MESSAGES} messages.`,
    );
  }
  const messages: NormalizedMessage[] = [];
  for (const raw of rawMessages) {
    const author = objectValue(raw.author);
    const role = roleValue(author?.role);
    const text = messageText(raw);
    if (role === undefined || text === undefined) continue;
    const content = cleanMessageContent(text);
    const index = messages.length;
    const externalId = stringValue(raw.id);
    const createdAt = dateString(raw.create_time);
    const contentRecord = objectValue(raw.content);
    const metadata = objectValue(raw.metadata);
    const modelSlug = stringValue(metadata?.model_slug);
    messages.push({
      ...(externalId === undefined ? {} : { externalId }),
      index,
      role,
      content,
      contentHash: hashMessage({
        provider: ConversationProvider.ChatGpt,
        conversationExternalId: input.shareId,
        role,
        index,
        content,
      }),
      ...(createdAt === undefined ? {} : { createdAt }),
      metadata: {
        ...(stringValue(contentRecord?.content_type) === undefined
          ? {}
          : { contentType: stringValue(contentRecord?.content_type) }),
        ...(modelSlug === undefined ? {} : { modelSlug }),
      },
    });
  }
  if (messages.length === 0) {
    throw new ImporterError(
      "CONVERSATION_EMPTY",
      "The ChatGPT shared link contains no readable text messages.",
    );
  }
  const title = cleanOptionalText(stringValue(payload.title) ?? "");
  const createdAt = dateString(payload.create_time);
  const providerConversationId = stringValue(payload.conversation_id);
  return {
    provider: ConversationProvider.ChatGpt,
    externalId: input.shareId,
    ...(title === undefined ? {} : { title }),
    sourceUrl: input.sourceUrl,
    ...(createdAt === undefined ? {} : { createdAt }),
    messages,
    conversationHash: hashConversation({
      provider: ConversationProvider.ChatGpt,
      externalId: input.shareId,
      title,
      messages,
    }),
    metadata: {
      sourceKind: "shared-link",
      shareId: input.shareId,
      ...(providerConversationId === undefined ? {} : { providerConversationId }),
    },
  };
}
