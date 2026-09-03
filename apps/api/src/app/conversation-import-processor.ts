import { createHash } from "node:crypto";

import type {
  ImportRepository,
  ConversationImportDelta,
  IncrementalImportPlan,
  PersistImportConcept,
  PersistImportClaim,
  PersistImportConflict,
  PersistImportConversation,
  PersistImportDecision,
  PersistImportSuggestion,
} from "@conversation-knowledge/database";
import type {
  ConversationProvider,
  NormalizedConversation,
} from "@conversation-knowledge/importers";
import {
  embedText,
  detectPotentialConflicts,
  enhanceAmbiguousSuggestions,
  extractDecisions,
  generateKnowledgeSuggestions,
  LOCAL_EMBEDDING_MODEL,
  runKnowledgeEngine,
  DisabledReasoningProvider,
  type ReasoningProvider,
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
  newMessageCount: number;
  changedMessageCount: number;
  unchangedMessageCount: number;
  removedMessageCount: number;
  conversationCount?: number;
  conceptCount?: number;
  suggestionCount?: number;
  claimCount?: number;
  conflictCount?: number;
  decisionCount?: number;
}

function analysisWindow(
  conversation: NormalizedConversation,
  delta: ConversationImportDelta,
): NormalizedConversation | undefined {
  const affected = new Set([...delta.newPositions, ...delta.changedPositions]);
  if (affected.size === 0) return undefined;
  const affectedIndexes = conversation.messages
    .map((message, index) => (affected.has(message.index) ? index : undefined))
    .filter((index): index is number => index !== undefined);
  const firstAffected = affectedIndexes[0];
  const lastAffected = affectedIndexes.at(-1);
  if (firstAffected === undefined || lastAffected === undefined) return undefined;
  let start = firstAffected;
  for (let index = firstAffected - 1; index >= 0; index -= 1) {
    start = index;
    if (conversation.messages[index]?.role === "user") break;
  }
  let end = lastAffected;
  while (
    end + 1 < conversation.messages.length &&
    conversation.messages[end + 1]?.role !== "user"
  ) {
    end += 1;
  }
  return { ...conversation, messages: conversation.messages.slice(start, end + 1) };
}

function importCheckpoints(conversations: readonly NormalizedConversation[]) {
  return conversations.map((conversation) => ({
    provider: conversation.provider,
    externalId: conversation.externalId,
    contentHash: conversation.conversationHash,
    messages: conversation.messages.map((message) => ({
      position: message.index,
      contentHash: message.contentHash,
    })),
  }));
}

function incrementalIdempotencyKey(baseKey: string, plan: IncrementalImportPlan): string {
  const previousHashes = plan.conversations
    .flatMap((conversation) =>
      conversation.previousContentHash === undefined ? [] : [conversation.previousContentHash],
    )
    .sort();
  if (!hasIncrementalChanges(plan) || previousHashes.length === 0) return baseKey;
  return createHash("sha256")
    .update("incremental-import-v1")
    .update("\0")
    .update(baseKey)
    .update("\0")
    .update(previousHashes.join("\0"))
    .digest("hex");
}

function hasIncrementalChanges(plan: IncrementalImportPlan): boolean {
  return plan.newMessageCount + plan.changedMessageCount + plan.removedMessageCount > 0;
}

export class ConversationImportProcessor {
  public constructor(
    private readonly repository: ImportRepository,
    private readonly reasoningProvider: ReasoningProvider = new DisabledReasoningProvider(),
    private readonly maximumReasoningCases = 8,
  ) {}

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
    const plan: IncrementalImportPlan = await this.repository.planIncremental({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      conversations: importCheckpoints(input.conversations),
    });
    const started = await this.repository.start({
      ownerId: input.ownerId,
      knowledgeSpaceId: input.knowledgeSpaceId,
      kind: input.kind,
      idempotencyKey: incrementalIdempotencyKey(input.idempotencyKey, plan),
      sourceLabel: input.sourceLabel,
      ...(input.provider === undefined ? {} : { provider: input.provider }),
      messageCount,
    });
    if (started.reused) {
      if (!hasIncrementalChanges(plan)) {
        await this.repository.touchImportedConversations({
          ownerId: input.ownerId,
          conversations: input.conversations.map((conversation) => ({
            provider: conversation.provider,
            externalId: conversation.externalId,
            ...(conversation.title === undefined ? {} : { title: conversation.title }),
            ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
            metadata: { ...conversation.metadata },
          })),
        });
      }
      return {
        jobId: started.job.id,
        status: started.job.status,
        reused: true,
        messageCount: started.job.messageCount,
        processedMessageCount: hasIncrementalChanges(plan) ? started.job.processedMessageCount : 0,
        newMessageCount: plan.newMessageCount,
        changedMessageCount: plan.changedMessageCount,
        unchangedMessageCount: plan.unchangedMessageCount,
        removedMessageCount: plan.removedMessageCount,
      };
    }

    try {
      const deltaByConversation = new Map(
        plan.conversations.map((delta) => [`${delta.provider}\0${delta.externalId}`, delta]),
      );
      const analysisConversations = input.conversations.flatMap((conversation) => {
        const delta = deltaByConversation.get(
          `${conversation.provider}\0${conversation.externalId}`,
        );
        if (delta === undefined) throw new Error("Incremental import plan is incomplete.");
        const window = analysisWindow(conversation, delta);
        return window === undefined ? [] : [window];
      });
      const result = runKnowledgeEngine(analysisConversations);
      const storedClaims =
        (await this.repository.listActiveClaims?.(input.ownerId, input.knowledgeSpaceId)) ?? [];
      const conflictCandidates = detectPotentialConflicts([
        ...storedClaims.map((claim) => ({ ...claim, id: `db:${claim.id}` })),
        ...result.claims,
      ]);
      const deterministicDrafts = generateKnowledgeSuggestions(result);
      const { suggestions: drafts } = await enhanceAmbiguousSuggestions(
        result,
        deterministicDrafts,
        this.reasoningProvider,
        this.maximumReasoningCases,
      );
      const newConceptDrafts = new Map(
        drafts
          .filter((draft) => draft.type === "NEW_CONCEPT")
          .map((draft) => [draft.subjectConceptId, draft]),
      );
      const conversations: PersistImportConversation[] = input.conversations.map((conversation) => {
        const delta = deltaByConversation.get(
          `${conversation.provider}\0${conversation.externalId}`,
        );
        if (delta === undefined) throw new Error("Incremental import plan is incomplete.");
        const processedPositions = new Set([...delta.newPositions, ...delta.changedPositions]);
        return {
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
            ...(processedPositions.has(message.index)
              ? { embedding: embedText(message.content).vector }
              : {}),
          })),
        };
      });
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
      const claims: PersistImportClaim[] = result.claims.map((claim) => ({
        engineId: claim.id,
        conceptEngineId: claim.conceptId,
        statement: claim.statement,
        normalizedStatement: claim.normalizedStatement,
        confidence: claim.confidence,
        source: {
          conversationExternalId: claim.source.conversationExternalId,
          position: claim.source.messageStart ?? 0,
          extractorVersion: claim.source.extractorVersion,
        },
      }));
      const conflicts: PersistImportConflict[] = conflictCandidates.map((conflict) => ({
        leftClaimRef: conflict.leftClaimId,
        rightClaimRef: conflict.rightClaimId,
        confidence: conflict.confidence,
        rationale: conflict.rationale,
        signals: conflict.signals,
      }));
      const decisions: PersistImportDecision[] = input.conversations.flatMap((conv) => {
        return extractDecisions({
          conversationId: conv.externalId,
          conversationTitle: conv.title,
          messages: conv.messages,
        }).map((d) => ({
          title: d.title,
          rationale: d.rationale,
          alternatives: d.alternatives,
          confidence: d.confidence,
          conversationExternalId: conv.externalId,
          position: d.messagePosition,
          conceptEngineId: d.conceptId,
        }));
      });
      const completed = await this.repository.persistProcessed({
        jobId: started.job.id,
        ownerId: input.ownerId,
        engineVersion: result.engineVersion,
        embeddingModel: LOCAL_EMBEDDING_MODEL,
        conversations,
        concepts,
        claims,
        conflicts,
        suggestions,
        decisions,
        plan,
      });
      return {
        jobId: completed.job.id,
        status: completed.job.status,
        reused: false,
        messageCount: completed.job.messageCount,
        processedMessageCount: completed.job.processedMessageCount,
        newMessageCount: plan.newMessageCount,
        changedMessageCount: plan.changedMessageCount,
        unchangedMessageCount: plan.unchangedMessageCount,
        removedMessageCount: plan.removedMessageCount,
        conversationCount: completed.conversationCount,
        conceptCount: completed.conceptCount,
        claimCount: completed.claimCount,
        conflictCount: completed.conflictCount,
        suggestionCount: completed.suggestionCount,
        decisionCount: completed.decisionCount,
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
