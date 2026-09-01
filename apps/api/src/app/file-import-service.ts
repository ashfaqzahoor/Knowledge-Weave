import { createHash } from "node:crypto";

import type { ImportRepository } from "@conversation-knowledge/database";
import { importConversationFile } from "@conversation-knowledge/importers";
import type { ConversationProvider } from "@conversation-knowledge/importers";
import type { FileImportView } from "@conversation-knowledge/shared";
import type { ReasoningProvider } from "@conversation-knowledge/knowledge-engine";

import { ConversationImportProcessor } from "./conversation-import-processor.js";

function idempotencyKey(spaceId: string, bytes: Uint8Array): string {
  return createHash("sha256").update("file-import-v1").update(spaceId).update(bytes).digest("hex");
}

export class FileImportService {
  private readonly processor: ConversationImportProcessor;

  public constructor(
    repository: ImportRepository,
    reasoningProvider?: ReasoningProvider,
    maximumReasoningCases?: number,
  ) {
    this.processor = new ConversationImportProcessor(
      repository,
      reasoningProvider,
      maximumReasoningCases,
    );
  }

  public async importFile(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    fileName: string;
    mediaType?: string;
    provider?: ConversationProvider;
    bytes: Uint8Array;
  }): Promise<FileImportView> {
    const normalized = await importConversationFile(input);
    const providers = new Set(
      normalized.conversations.map((conversation) => conversation.provider),
    );
    const result = await this.processor.process({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      kind: "FILE",
      idempotencyKey: idempotencyKey(input.knowledgeSpaceId, input.bytes),
      sourceLabel: normalized.fileName,
      ...(providers.size === 1 ? { provider: [...providers][0] } : {}),
      conversations: normalized.conversations,
    });
    return { ...result, fileName: normalized.fileName, format: normalized.format };
  }
}
