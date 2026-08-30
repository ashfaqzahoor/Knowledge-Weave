import type {
  ImportRepository,
  PersistImportConcept,
  PersistImportConversation,
  PersistImportSuggestion,
} from "@conversation-knowledge/database";
import type {
  ConversationProvider,
  NormalizedConversation,
} from "@conversation-knowledge/importers";
import {
  embedText,
  generateKnowledgeSuggestions,
  LOCAL_EMBEDDING_MODEL,
  runKnowledgeEngine,
} from "@conversation-knowledge/knowledge-engine";

const roleMap = {
  user: "USER",
  assistant: "ASSISTANT",
  system: "SYSTEM",
  tool: "TOOL",
} as const;

function dateValue(value: string | undefined): Date | undefined {
  return value === undefined ? undefined : new Date(value);
}

export interface ProcessedConversationImport {
  jobId: string;
  status:
    "PENDING" | "FETCHING" | "PARSING" | "ANALYZING" | "REVIEW_REQUIRED" | "COMPLETED" | "FAILED";
  reused: boolean;
  messageCount: number;
  processedMessageCount: number;
  conversationCount?: number;
  conceptCount?: number;
  suggestionCount?: number;
}

export class ConversationImportProcessor {
  public constructor(private readonly repository: ImportRepository) {}

  public async process(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    kind: "FILE" | "URL";
    idempotencyKey: string;
    sourceLabel: string;
    provider?: ConversationProvider;
    conversations: readonly NormalizedConversation[];
  }): Promise<ProcessedConversationImport> {
    const messageCount = input.conversations.reduce(
      (count, conversation) => count + conversation.messages.length,
      0,
    );
    const started = await this.repository.start({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      sourceLabel: input.sourceLabel,
      ...(input.provider === undefined ? {} : { provider: input.provider }),
      messageCount,
    });
    if (started.reused) {
      return {
        jobId: started.job.id,
        status: started.job.status,
        reused: true,
        messageCount: started.job.messageCount,
        processedMessageCount: started.job.processedMessageCount,
      };
    }

    try {
      const result = runKnowledgeEngine(input.conversations);
      const drafts = generateKnowledgeSuggestions(result);
      const newConceptDrafts = new Map(
        drafts
          .filter((draft) => draft.type === "NEW_CONCEPT")
          .map((draft) => [draft.subjectConceptId, draft]),
      );
      const conversations: PersistImportConversation[] = input.conversations.map(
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
      const message =
        error instanceof Error ? error.message : "Conversation import processing failed.";
      await this.repository.fail(input.ownerId, started.job.id, code, message);
      throw error;
    }
  }
}
