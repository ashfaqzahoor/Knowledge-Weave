import { createHash } from "node:crypto";

import { ImporterError } from "../core/errors.js";
import { fixtureCollectionSchema, fixtureConversationSchema } from "../core/schemas.js";
import {
  ConversationProvider,
  type MessageRole,
  type NormalizedConversation,
  type NormalizedMessage,
} from "../core/types.js";
import {
  FixtureConversationImporter,
  importFixtureCollection,
} from "../fixture/fixture-importer.js";
import { cleanMessageContent, cleanOptionalText } from "../normalization/clean-content.js";
import { hashConversation, hashMessage } from "../normalization/hash.js";
import { MAX_FILE_MESSAGES, validateConversationFile } from "./file-security.js";

export interface FileConversationInput {
  fileName: string;
  mediaType?: string;
  bytes: Uint8Array;
  provider?: ConversationProvider;
}

export interface FileConversationResult {
  format: "json" | "markdown" | "text";
  fileName: string;
  conversations: readonly NormalizedConversation[];
}

const ROLE_MARKER =
  /^(?:#{1,6}\s+)?(?:\*\*)?(user|assistant|system|tool)(?:\s*:)?(?:\*\*)?\s*:?\s*(.*)$/iu;

function digest(value: Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function titleFromFile(fileName: string, text: string, markdown: boolean): string {
  if (markdown) {
    const heading = text
      .split(/\r?\n/u)
      .map((line) => /^#\s+(.+)$/u.exec(line)?.[1]?.trim())
      .find((value) => value !== undefined && value.length > 0);
    if (heading !== undefined) return heading.slice(0, 240);
  }
  const finalDot = fileName.lastIndexOf(".");
  return (finalDot > 0 ? fileName.slice(0, finalDot) : fileName).slice(0, 240);
}

function parseRoleBlocks(text: string): { role: MessageRole; content: string }[] {
  const messages: { role: MessageRole; content: string }[] = [];
  let role: MessageRole | undefined;
  let lines: string[] = [];
  const flush = (): void => {
    const content = cleanOptionalText(lines.join("\n"));
    if (role !== undefined && content !== undefined) messages.push({ role, content });
    lines = [];
  };

  for (const line of text.replaceAll("\r\n", "\n").replaceAll("\r", "\n").split("\n")) {
    const match = ROLE_MARKER.exec(line.trim());
    if (match?.[1] !== undefined) {
      flush();
      role = match[1].toLocaleLowerCase("en-US") as MessageRole;
      if (match[2]?.trim()) lines.push(match[2]);
    } else {
      lines.push(line);
    }
  }
  flush();
  if (messages.length > 0) return messages;
  return [{ role: "user", content: cleanMessageContent(text) }];
}

function normalizeTextFile(
  input: FileConversationInput,
  fileName: string,
  text: string,
  markdown: boolean,
): NormalizedConversation {
  const provider = input.provider ?? ConversationProvider.Other;
  const externalId = `file-${digest(input.bytes)}`;
  const parsed = parseRoleBlocks(text);
  if (parsed.length > MAX_FILE_MESSAGES) {
    throw new ImporterError(
      "MESSAGE_LIMIT_EXCEEDED",
      `A file may contain at most ${MAX_FILE_MESSAGES} messages.`,
    );
  }
  const messages: NormalizedMessage[] = parsed.map((message, index) => {
    const content = cleanMessageContent(message.content);
    return {
      index,
      role: message.role,
      content,
      contentHash: hashMessage({
        provider,
        conversationExternalId: externalId,
        role: message.role,
        index,
        content,
      }),
      metadata: {},
    };
  });
  const title = titleFromFile(fileName, text, markdown);
  return {
    provider,
    externalId,
    title,
    messages,
    conversationHash: hashConversation({ provider, externalId, title, messages }),
    metadata: { importFormat: markdown ? "markdown" : "text", sourceFileName: fileName },
  };
}

async function normalizeJson(value: unknown): Promise<NormalizedConversation[]> {
  const collection = fixtureCollectionSchema.safeParse(value);
  if (collection.success) return importFixtureCollection(collection.data);
  const conversation = fixtureConversationSchema.safeParse(value);
  if (conversation.success) {
    const importer = new FixtureConversationImporter();
    return [await importer.import({ kind: "fixture", value: conversation.data })];
  }
  throw new ImporterError(
    "JSON_STRUCTURE_INVALID",
    "JSON must be a version 1 conversation or conversation collection.",
  );
}

export async function importConversationFile(
  input: FileConversationInput,
): Promise<FileConversationResult> {
  const validated = validateConversationFile(input);
  let conversations: readonly NormalizedConversation[];
  if (validated.format === "json") {
    let value: unknown;
    try {
      value = JSON.parse(validated.text) as unknown;
    } catch (error) {
      throw new ImporterError("JSON_STRUCTURE_INVALID", "The JSON file is not valid JSON.", {
        cause: error,
      });
    }
    conversations = await normalizeJson(value);
  } else {
    conversations = [
      normalizeTextFile(input, validated.fileName, validated.text, validated.format === "markdown"),
    ];
  }
  const messageCount = conversations.reduce((count, item) => count + item.messages.length, 0);
  if (conversations.length === 0) {
    throw new ImporterError("CONVERSATION_EMPTY", "The file contains no conversations.");
  }
  if (messageCount > MAX_FILE_MESSAGES) {
    throw new ImporterError(
      "MESSAGE_LIMIT_EXCEEDED",
      `A file may contain at most ${MAX_FILE_MESSAGES} messages.`,
    );
  }
  return { format: validated.format, fileName: validated.fileName, conversations };
}
