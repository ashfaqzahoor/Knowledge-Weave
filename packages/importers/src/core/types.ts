export enum ConversationProvider {
  ChatGpt = "CHATGPT",
  Claude = "CLAUDE",
  Gemini = "GEMINI",
  Other = "OTHER",
}

export const MESSAGE_ROLES = ["user", "assistant", "system", "tool"] as const;

export type MessageRole = (typeof MESSAGE_ROLES)[number];
export type NormalizedMetadata = Readonly<Record<string, unknown>>;

export interface NormalizedMessage {
  externalId?: string;
  index: number;
  role: MessageRole;
  content: string;
  contentHash: string;
  createdAt?: string;
  metadata: NormalizedMetadata;
}

export interface NormalizedConversation {
  provider: ConversationProvider;
  externalId: string;
  title?: string;
  sourceUrl?: string;
  createdAt?: string;
  messages: readonly NormalizedMessage[];
  conversationHash: string;
  metadata: NormalizedMetadata;
}
