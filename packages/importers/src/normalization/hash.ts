import { createHash } from "node:crypto";

import type { ConversationProvider, MessageRole, NormalizedMessage } from "../core/types.js";

function hashFields(fields: readonly string[]): string {
  const hash = createHash("sha256");

  for (const field of fields) {
    hash.update(String(Buffer.byteLength(field, "utf8")));
    hash.update(":");
    hash.update(field, "utf8");
    hash.update(";");
  }

  return hash.digest("hex");
}

export interface MessageHashInput {
  provider: ConversationProvider;
  conversationExternalId: string;
  role: MessageRole;
  index: number;
  content: string;
}

export function hashMessage(input: MessageHashInput): string {
  return hashFields([
    "normalized-message-v1",
    input.provider,
    input.conversationExternalId,
    input.role,
    String(input.index),
    input.content,
  ]);
}

export interface ConversationHashInput {
  provider: ConversationProvider;
  externalId: string;
  title?: string;
  messages: readonly Pick<NormalizedMessage, "contentHash">[];
}

export function hashConversation(input: ConversationHashInput): string {
  return hashFields([
    "normalized-conversation-v1",
    input.provider,
    input.externalId,
    input.title ?? "",
    ...input.messages.map((message) => message.contentHash),
  ]);
}
