import { createHash } from "node:crypto";

import type {
  ImportRepository,
  PersistImportConcept,
  PersistImportConversation,
  PersistImportSuggestion,
} from "@conversation-knowledge/database";
import { importConversationFile } from "@conversation-knowledge/importers";
import type { ConversationProvider } from "@conversation-knowledge/importers";
import {
  embedText,
  generateKnowledgeSuggestions,
  LOCAL_EMBEDDING_MODEL,
  runKnowledgeEngine,
} from "@conversation-knowledge/knowledge-engine";
import type { FileImportView } from "@conversation-knowledge/shared";

const roleMap = {
  user: "USER",
  assistant: "ASSISTANT",
  system: "SYSTEM",
  tool: "TOOL",
} as const;

function idempotencyKey(spaceId: string, bytes: Uint8Array): string {
  return createHash("sha256").update("file-import-v1").update(spaceId).update(bytes).digest("hex");
}

function dateValue(value: string | undefined): Date | undefined {
  return value === undefined ? undefined : new Date(value);
}

export class FileImportService {
  public constructor(private readonly repository: ImportRepository) {}

  public async importFile(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    fileName: string;
    mediaType?: string;
    provider?: ConversationProvider;
    bytes: Uint8Array;
  }): Promise<FileImportView> {
    const normalized = await importConversationFile(input);
    const messageCount = normalized.conversations.reduce(
      (count, conversation) => count + conversation.messages.length,
      0,
    );
    const providers = new Set(
      normalized.conversations.map((conversation) => conversation.provider),
    );
    const started = await this.repository.start({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      idempotencyKey: idempotencyKey(input.knowledgeSpaceId, input.bytes),
      sourceLabel: normalized.fileName,
      ...(providers.size === 1 ? { provider: [...providers][0] } : {}),
      messageCount,
    });
    if (started.reused) {
      return {
        jobId: started.job.id,
        status: started.job.status,
        reused: true,
        fileName: normalized.fileName,
        format: normalized.format,
        messageCount: started.job.messageCount,
        processedMessageCount: started.job.processedMessageCount,
      };
    }

    try {
      const result = runKnowledgeEngine(normalized.conversations);
      const drafts = generateKnowledgeSuggestions(result);
      const newConceptDrafts = new Map(
        drafts
          .filter((draft) => draft.type === "NEW_CONCEPT")
          .map((draft) => [draft.subjectConceptId, draft]),
      );
      const conversations: PersistImportConversation[] = normalized.conversations.map(
        (conversation) => ({
          provider: conversation.provider,
          externalId: conversation.externalId,
          ...(conversation.title === undefined ? {} : { title: conversation.title }),
          ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
          ...(conversation.createdAt === undefined
            ? {}
            : { createdAt: dateValue(conversation.createdAt) }),
          contentHash: conversation.conversationHash,
          metadata: { ...conversation.metadata },
          messages: conversation.messages.map((message) => ({
            position: message.index,
            role: roleMap[message.role],
            content: message.content,
            contentHash: message.contentHash,
            ...(message.externalId === undefined ? {} : { externalId: message.externalId }),
            ...(message.createdAt === undefined ? {} : { createdAt: dateValue(message.createdAt) }),
            metadata: { ...message.metadata },
            embedding: embedText(message.content).vector,
          })),
        }),
      );
      const concepts: PersistImportConcept[] = result.concepts.map((concept) => {
        const embedding = embedText([concept.name, ...concept.aliases].join(" "));
        return {
          engineId: concept.id,
          name: concept.name,
          normalizedName: concept.normalizedName,
          confidence: newConceptDrafts.get(concept.id)?.confidence ?? 0.65,
          embeddingContentHash: embedding.contentHash,
          embedding: embedding.vector,
          sources: concept.sources.map((source) => ({
            conversationExternalId: source.conversationExternalId,
            ...(source.messageStart === undefined ? {} : { startPosition: source.messageStart }),
            ...(source.messageEnd === undefined ? {} : { endPosition: source.messageEnd }),
            extractorVersion: source.extractorVersion,
          })),
        };
      });
      const suggestions: PersistImportSuggestion[] = drafts.map((draft) => ({
        key: draft.id,
        type: draft.type,
        subjectEngineId: draft.subjectConceptId,
        ...(draft.candidateConceptId === undefined
          ? {}
          : { candidateEngineId: draft.candidateConceptId }),
        confidence: draft.confidence,
        recommendation: draft.recommendation,
        rationale: draft.rationale,
        payload: { ...draft.payload, signals: [...draft.signals] },
      }));
      const completed = await this.repository.persistProcessed({
        jobId: started.job.id,
        ownerId: input.ownerId,
        engineVersion: result.engineVersion,
        embeddingModel: LOCAL_EMBEDDING_MODEL,
        conversations,
        concepts,
        suggestions,
      });
      return {
        jobId: completed.job.id,
        status: completed.job.status,
        reused: false,
        fileName: normalized.fileName,
        format: normalized.format,
        messageCount: completed.job.messageCount,
        processedMessageCount: completed.job.processedMessageCount,
        conversationCount: completed.conversationCount,
        conceptCount: completed.conceptCount,
        suggestionCount: completed.suggestionCount,
      };
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error
          ? String(error.code)
          : "IMPORT_PROCESSING_FAILED";
      const message = error instanceof Error ? error.message : "File import processing failed.";
      await this.repository.fail(input.ownerId, started.job.id, code, message);
      throw error;
    }
  }
}
