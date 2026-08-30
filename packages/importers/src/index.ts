export const IMPORTER_CONTRACT_VERSION = 1 as const;

export { ImporterError } from "./core/errors.js";
export type { ImporterErrorCode } from "./core/errors.js";
export {
  fixtureCollectionSchema,
  fixtureConversationSchema,
  fixtureMessageSchema,
} from "./core/schemas.js";
export { ConversationProvider, MESSAGE_ROLES } from "./core/types.js";
export type {
  MessageRole,
  NormalizedConversation,
  NormalizedMessage,
  NormalizedMetadata,
} from "./core/types.js";
export {
  FixtureConversationImporter,
  importFixtureCollection,
} from "./fixture/fixture-importer.js";
export { importConversationFile } from "./file/file-importer.js";
export type { FileConversationInput, FileConversationResult } from "./file/file-importer.js";
export {
  MAX_FILE_BYTES,
  MAX_FILE_MESSAGES,
  validateConversationFile,
} from "./file/file-security.js";
export type { SupportedFileFormat, ValidatedFile } from "./file/file-security.js";
export {
  importChatGptSharedConversation,
  MAX_SHARED_RESPONSE_BYTES,
} from "./chatgpt/chatgpt-share-adapter.js";
export type { ChatGptShareDependencies } from "./chatgpt/chatgpt-share-adapter.js";
export {
  MAX_CHATGPT_SHARED_MESSAGES,
  parseChatGptSharePayload,
} from "./chatgpt/chatgpt-share-parser.js";
export {
  isChatGptShareUrl,
  isPublicNetworkAddress,
  validateChatGptShareUrl,
} from "./chatgpt/chatgpt-share-url.js";
export type { ChatGptShareLocation } from "./chatgpt/chatgpt-share-url.js";
export { cleanMessageContent, cleanOptionalText } from "./normalization/clean-content.js";
export { hashConversation, hashMessage } from "./normalization/hash.js";
export { orderMessages } from "./normalization/order.js";

export interface ImportInput {
  kind: "file" | "fixture" | "text" | "url";
  value: unknown;
}

export interface ConversationImporter<TConversation> {
  canHandle(input: ImportInput): boolean;
  import(input: ImportInput): Promise<TConversation>;
}
