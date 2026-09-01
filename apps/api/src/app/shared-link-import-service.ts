import { createHash } from "node:crypto";

import type { ImportRepository } from "@conversation-knowledge/database";
import {
  ConversationProvider,
  importSharedConversation,
  type SharedConversationDependencies,
} from "@conversation-knowledge/importers";
import type { UrlImportView } from "@conversation-knowledge/shared";
import type { ReasoningProvider } from "@conversation-knowledge/knowledge-engine";

import { ConversationImportProcessor } from "./conversation-import-processor.js";

function idempotencyKey(
  spaceId: string,
  provider: string,
  sourceUrl: string,
  contentHash: string,
): string {
  return createHash("sha256")
    .update("shared-url-import-v2")
    .update("\0")
    .update(spaceId)
    .update("\0")
    .update(provider)
    .update("\0")
    .update(sourceUrl)
    .update("\0")
    .update(contentHash)
    .digest("hex");
}

function supportedProvider(
  provider: ConversationProvider,
): ConversationProvider.ChatGpt | ConversationProvider.Claude | ConversationProvider.Gemini {
  if (
    provider === ConversationProvider.ChatGpt ||
    provider === ConversationProvider.Claude ||
    provider === ConversationProvider.Gemini
  ) {
    return provider;
  }
  throw new Error(`Unsupported shared-link provider: ${provider}`);
}

export class SharedLinkImportService {
  private readonly processor: ConversationImportProcessor;

  public constructor(
    repository: ImportRepository,
    private readonly dependencies?: SharedConversationDependencies,
    reasoningProvider?: ReasoningProvider,
    maximumReasoningCases?: number,
  ) {
    this.processor = new ConversationImportProcessor(
      repository,
      reasoningProvider,
      maximumReasoningCases,
    );
  }

  public async importUrl(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    url: string;
  }): Promise<UrlImportView> {
    const conversation = await importSharedConversation(input.url, this.dependencies);
    const provider = supportedProvider(conversation.provider);
    const sourceUrl = conversation.sourceUrl ?? input.url;
    const result = await this.processor.process({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      kind: "URL",
      idempotencyKey: idempotencyKey(
        input.knowledgeSpaceId,
        provider,
        sourceUrl,
        conversation.conversationHash,
      ),
      sourceLabel: sourceUrl,
      provider,
      conversations: [conversation],
    });
    return {
      ...result,
      provider,
      sourceUrl,
      ...(conversation.title === undefined ? {} : { title: conversation.title }),
    };
  }
}
