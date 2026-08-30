export const IMPORTER_CONTRACT_VERSION = 1 as const;

export interface ImportInput {
  kind: "file" | "fixture" | "text" | "url";
  value: unknown;
}

export interface ConversationImporter<TConversation> {
  canHandle(input: ImportInput): boolean;
  import(input: ImportInput): Promise<TConversation>;
}
