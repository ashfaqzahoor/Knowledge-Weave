import { createHash } from "node:crypto";

import type { ImportRepository } from "@conversation-knowledge/database";
import {
  ConversationProvider,
  importChatGptSharedConversation,
  type ChatGptShareDependencies,
} from "@conversation-knowledge/importers";
import type { UrlImportView } from "@conversation-knowledge/shared";

import { ConversationImportProcessor } from "./conversation-import-processor.js";

function idempotencyKey(spaceId: string, sourceUrl: string): string {
  return createHash("sha256")
    .update("chatgpt-url-import-v1")
    .update(spaceId)
    .update(sourceUrl)
    .digest("hex");
}

export class ChatGptImportService {
  private readonly processor: ConversationImportProcessor;

  public constructor(
    repository: ImportRepository,
    private readonly dependencies?: ChatGptShareDependencies,
  ) {
    this.processor = new ConversationImportProcessor(repository);
  }

  public async importUrl(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    url: string;
  }): Promise<UrlImportView> {
    const conversation = await importChatGptSharedConversation(input.url, this.dependencies);
    const sourceUrl = conversation.sourceUrl ?? input.url;
    const result = await this.processor.process({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      kind: "URL",
      idempotencyKey: idempotencyKey(input.knowledgeSpaceId, sourceUrl),
      sourceLabel: sourceUrl,
      provider: ConversationProvider.ChatGpt,
      conversations: [conversation],
    });
    return {
      ...result,
      provider: "CHATGPT",
      sourceUrl,
      ...(conversation.title === undefined ? {} : { title: conversation.title }),
    };
  }
}
