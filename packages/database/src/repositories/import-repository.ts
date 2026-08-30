import { and, eq, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import { DomainInvariantError } from "../domain/invariants.js";
import {
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  conversations,
  importJobs,
  knowledgeSpaces,
  knowledgeSuggestions,
  messageEmbeddings,
  messages,
  revisions,
  sources,
  workspaces,
  type ImportJob,
} from "../schema/index.js";

type Provider = "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
type MessageRole = "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
type SuggestionType = "NEW_CONCEPT" | "MERGE_CONCEPT" | "MOVE_CONCEPT" | "NEW_RELATIONSHIP";

export interface PersistImportConversation {
  provider: Provider;
  externalId: string;
  title?: string;
  sourceUrl?: string;
  createdAt?: Date;
  contentHash: string;
  metadata: Record<string, unknown>;
  messages: readonly {
    position: number;
    role: MessageRole;
    content: string;
    contentHash: string;
    externalId?: string;
    createdAt?: Date;
    metadata: Record<string, unknown>;
    embedding: readonly number[];
  }[];
}

export interface PersistImportConcept {
  engineId: string;
  name: string;
  normalizedName: string;
  confidence: number;
  embeddingContentHash: string;
  embedding: readonly number[];
  sources: readonly {
    conversationExternalId: string;
    startPosition?: number;
    endPosition?: number;
    extractorVersion: string;
  }[];
}

export interface PersistImportSuggestion {
  key: string;
  type: SuggestionType;
  subjectEngineId: string;
  candidateEngineId?: string;
  confidence: number;
  recommendation: "AUTO_ACCEPT" | "REVIEW" | "IGNORE";
  rationale: string;
  payload: Record<string, unknown>;
}

export interface PersistProcessedImportInput {
  jobId: string;
  ownerId: string;
  engineVersion: string;
  embeddingModel: string;
  conversations: readonly PersistImportConversation[];
  concepts: readonly PersistImportConcept[];
  suggestions: readonly PersistImportSuggestion[];
}

export interface CompletedImport {
  job: ImportJob;
  conversationCount: number;
  conceptCount: number;
  suggestionCount: number;
}

export class ImportRepository {
  public constructor(private readonly database: Database) {}

  public async start(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    kind: "FILE" | "URL";
    idempotencyKey: string;
    sourceLabel: string;
    provider?: Provider;
    messageCount: number;
  }): Promise<{ job: ImportJob; reused: boolean }> {
    const [scope] = await this.database
      .select({ workspaceId: workspaces.id })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(
        and(eq(knowledgeSpaces.id, input.knowledgeSpaceId), eq(workspaces.ownerId, input.ownerId)),
      )
      .limit(1);
    if (scope === undefined) {
      throw new DomainInvariantError("KNOWLEDGE_SPACE_NOT_FOUND", "Knowledge space not found.");
    }
    const now = new Date();
    const [created] = await this.database
      .insert(importJobs)
      .values({
        workspaceId: scope.workspaceId,
        knowledgeSpaceId: input.knowledgeSpaceId,
        kind: input.kind,
        provider: input.provider,
        status: "ANALYZING",
        idempotencyKey: input.idempotencyKey,
        sourceLabel: input.sourceLabel,
        messageCount: input.messageCount,
        startedAt: now,
      })
      .onConflictDoNothing({
        target: [importJobs.workspaceId, importJobs.idempotencyKey],
      })
      .returning();
    if (created !== undefined) return { job: created, reused: false };
    const [existing] = await this.database
      .select()
      .from(importJobs)
      .where(
        and(
          eq(importJobs.workspaceId, scope.workspaceId),
          eq(importJobs.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (existing === undefined) throw new Error("Import idempotency did not resolve a job.");
    return { job: existing, reused: true };
  }

  public async fail(ownerId: string, jobId: string, code: string, message: string): Promise<void> {
    await this.database
      .update(importJobs)
      .set({
        status: "FAILED",
        errorCode: code.slice(0, 120),
        errorMessage: message.slice(0, 2_000),
        completedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(importJobs.id, jobId),
          sql`exists (select 1 from ${workspaces} where ${workspaces.id} = ${importJobs.workspaceId} and ${workspaces.ownerId} = ${ownerId})`,
        ),
      );
  }

  public async persistProcessed(input: PersistProcessedImportInput): Promise<CompletedImport> {
    return this.database.transaction(async (transaction) => {
      const [ownedJob] = await transaction
        .select({ job: importJobs })
        .from(importJobs)
        .innerJoin(workspaces, eq(importJobs.workspaceId, workspaces.id))
        .where(and(eq(importJobs.id, input.jobId), eq(workspaces.ownerId, input.ownerId)))
        .for("update")
        .limit(1);
      if (ownedJob === undefined) {
        throw new DomainInvariantError("IMPORT_JOB_NOT_FOUND", "Import job not found.");
      }
      const job = ownedJob.job;
      if (job.knowledgeSpaceId === null) {
        throw new DomainInvariantError("IMPORT_JOB_NOT_FOUND", "Import job not found.");
      }
      const knowledgeSpaceId = job.knowledgeSpaceId;
      const conversationIds = new Map<string, string>();
      const messageIds = new Map<string, Map<number, string>>();
      let firstConversationId: string | undefined;

      for (const conversation of input.conversations) {
        const [inserted] = await transaction
          .insert(conversations)
          .values({
            workspaceId: job.workspaceId,
            knowledgeSpaceId: job.knowledgeSpaceId,
            provider: conversation.provider,
            externalId: conversation.externalId,
            title: conversation.title,
            sourceUrl: conversation.sourceUrl,
            contentHash: conversation.contentHash,
            messageCount: conversation.messages.length,
            lastMessagePosition: conversation.messages.at(-1)?.position,
            providerCreatedAt: conversation.createdAt,
            metadata: conversation.metadata,
          })
          .onConflictDoNothing({
            target: [conversations.workspaceId, conversations.provider, conversations.externalId],
          })
          .returning();
        let stored = inserted;
        if (stored === undefined) {
          [stored] = await transaction
            .select()
            .from(conversations)
            .where(
              and(
                eq(conversations.workspaceId, job.workspaceId),
                eq(conversations.provider, conversation.provider),
                eq(conversations.externalId, conversation.externalId),
              ),
            )
            .limit(1);
          if (stored === undefined || stored.contentHash !== conversation.contentHash) {
            throw new DomainInvariantError(
              "CONVERSATION_REIMPORT_REQUIRED",
              "This conversation changed after an earlier import. Incremental re-import is handled in Phase 9.",
            );
          }
        }
        firstConversationId ??= stored.id;
        conversationIds.set(conversation.externalId, stored.id);
        const positions = new Map<number, string>();
        if (inserted !== undefined) {
          const insertedMessages = await transaction
            .insert(messages)
            .values(
              conversation.messages.map((message) => ({
                conversationId: stored.id,
                externalId: message.externalId,
                position: message.position,
                role: message.role,
                content: message.content,
                contentHash: message.contentHash,
                providerCreatedAt: message.createdAt,
                metadata: message.metadata,
              })),
            )
            .returning();
          for (const message of insertedMessages) positions.set(message.position, message.id);
          for (const [index, message] of insertedMessages.entries()) {
            const embedding = conversation.messages[index]?.embedding;
            if (embedding === undefined) continue;
            await transaction.insert(messageEmbeddings).values({
              messageId: message.id,
              model: input.embeddingModel,
              contentHash: message.contentHash,
              embedding: [...embedding],
            });
          }
        } else {
          const storedMessages = await transaction
            .select({ id: messages.id, position: messages.position })
            .from(messages)
            .where(eq(messages.conversationId, stored.id));
          for (const message of storedMessages) positions.set(message.position, message.id);
        }
        messageIds.set(conversation.externalId, positions);
      }

      const conceptIds = new Map<string, string>();
      for (const concept of input.concepts) {
        const [stored] = await transaction
          .insert(concepts)
          .values({
            workspaceId: job.workspaceId,
            canonicalName: concept.name,
            normalizedName: concept.normalizedName,
            confidence: concept.confidence,
          })
          .onConflictDoUpdate({
            target: [concepts.workspaceId, concepts.normalizedName],
            set: {
              confidence: sql`greatest(${concepts.confidence}, excluded.confidence)`,
              updatedAt: new Date(),
            },
          })
          .returning();
        if (stored === undefined) throw new Error("Concept upsert did not return a row.");
        conceptIds.set(concept.engineId, stored.id);
        await transaction
          .insert(conceptEmbeddings)
          .values({
            conceptId: stored.id,
            model: input.embeddingModel,
            contentHash: concept.embeddingContentHash,
            embedding: [...concept.embedding],
          })
          .onConflictDoUpdate({
            target: [conceptEmbeddings.conceptId, conceptEmbeddings.model],
            set: {
              contentHash: concept.embeddingContentHash,
              embedding: [...concept.embedding],
              updatedAt: new Date(),
            },
          });
        for (const source of concept.sources) {
          const conversationId = conversationIds.get(source.conversationExternalId);
          const positions = messageIds.get(source.conversationExternalId);
          const finalPosition = positions === undefined ? undefined : Math.max(...positions.keys());
          if (
            conversationId === undefined ||
            positions === undefined ||
            finalPosition === undefined
          ) {
            continue;
          }
          const startPosition = Math.min(source.startPosition ?? 0, finalPosition);
          const endPosition = Math.min(source.endPosition ?? finalPosition, finalPosition);
          await transaction.insert(sources).values({
            conceptId: stored.id,
            conversationId,
            startMessageId: positions.get(startPosition),
            endMessageId: positions.get(endPosition),
            startPosition,
            endPosition: Math.max(startPosition, endPosition),
            extractor: "knowledge-engine",
            extractorVersion: source.extractorVersion,
            confidence: concept.confidence,
          });
        }
      }

      let suggestionCount = 0;
      for (const suggestion of input.suggestions) {
        const subjectConceptId = conceptIds.get(suggestion.subjectEngineId);
        const candidateConceptId =
          suggestion.candidateEngineId === undefined
            ? undefined
            : conceptIds.get(suggestion.candidateEngineId);
        if (subjectConceptId === undefined) continue;
        if (suggestion.recommendation === "AUTO_ACCEPT" && suggestion.type === "NEW_CONCEPT") {
          const [placement] = await transaction
            .insert(conceptSpaces)
            .values({ conceptId: subjectConceptId, knowledgeSpaceId })
            .onConflictDoNothing()
            .returning();
          if (placement !== undefined) {
            await transaction.insert(revisions).values({
              workspaceId: job.workspaceId,
              actorType: "SYSTEM",
              entityType: "Concept",
              entityId: subjectConceptId,
              action: "UPDATED",
              currentValue: { knowledgeSpaceId, autoAccepted: true },
              reason: `Auto-accepted a safe new concept during import with ${input.engineVersion}.`,
            });
          }
          continue;
        }
        if (suggestion.recommendation !== "REVIEW") continue;
        const [created] = await transaction
          .insert(knowledgeSuggestions)
          .values({
            knowledgeSpaceId,
            deduplicationKey: `engine:${suggestion.key}`.slice(0, 128),
            type: suggestion.type,
            subjectConceptId,
            candidateConceptId,
            confidence: suggestion.confidence,
            rationale: suggestion.rationale,
            payload: suggestion.payload,
          })
          .onConflictDoNothing()
          .returning();
        if (created !== undefined) {
          suggestionCount += 1;
          await transaction.insert(revisions).values({
            workspaceId: job.workspaceId,
            actorType: "SYSTEM",
            entityType: "KnowledgeSuggestion",
            entityId: created.id,
            action: "CREATED",
            currentValue: {
              type: created.type,
              confidence: created.confidence,
              status: created.status,
            },
            reason: `Generated during conversation import with ${input.engineVersion}.`,
          });
        }
      }
      const completedAt = new Date();
      const [completed] = await transaction
        .update(importJobs)
        .set({
          conversationId: input.conversations.length === 1 ? firstConversationId : undefined,
          status: suggestionCount > 0 ? "REVIEW_REQUIRED" : "COMPLETED",
          processedMessageCount: job.messageCount,
          completedAt,
          updatedAt: completedAt,
        })
        .where(eq(importJobs.id, job.id))
        .returning();
      if (completed === undefined) throw new Error("Import completion did not return a job.");
      return {
        job: completed,
        conversationCount: input.conversations.length,
        conceptCount: input.concepts.length,
        suggestionCount,
      };
    });
  }
}
