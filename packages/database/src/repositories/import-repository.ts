import { and, eq, gte, inArray, lte, notInArray, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  planIncrementalImport,
  type IncomingConversationCheckpoint,
  type IncrementalImportPlan,
  type StoredConversationCheckpoint,
} from "../domain/incremental-import.js";
import { DomainInvariantError } from "../domain/invariants.js";
import {
  claims,
  conflicts,
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  conversations,
  decisions,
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
    embedding?: readonly number[];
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

export interface PersistImportClaim {
  engineId: string;
  conceptEngineId: string;
  statement: string;
  normalizedStatement: string;
  confidence: number;
  source: {
    conversationExternalId: string;
    position: number;
    extractorVersion: string;
  };
}

export interface PersistImportConflict {
  leftClaimRef: string;
  rightClaimRef: string;
  confidence: number;
  rationale: string;
  signals: readonly string[];
}

export interface PersistImportDecision {
  title: string;
  rationale: readonly string[];
  alternatives: readonly string[];
  confidence: number;
  conversationExternalId: string;
  position: number;
  conceptEngineId?: string;
}

export interface StoredClaimForAnalysis {
  id: string;
  conceptKey: string;
  statement: string;
  normalizedStatement: string;
  confidence: number;
}

export interface PersistProcessedImportInput {
  jobId: string;
  ownerId: string;
  engineVersion: string;
  embeddingModel: string;
  conversations: readonly PersistImportConversation[];
  concepts: readonly PersistImportConcept[];
  claims: readonly PersistImportClaim[];
  conflicts: readonly PersistImportConflict[];
  suggestions: readonly PersistImportSuggestion[];
  decisions?: readonly PersistImportDecision[];
  plan: IncrementalImportPlan;
}

export interface TouchImportConversation {
  provider: Provider;
  externalId: string;
  title?: string;
  sourceUrl?: string;
  metadata: Record<string, unknown>;
}

export interface CompletedImport {
  job: ImportJob;
  conversationCount: number;
  conceptCount: number;
  claimCount: number;
  conflictCount: number;
  suggestionCount: number;
  decisionCount?: number;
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
    if (existing.status === "FAILED") {
      const [retried] = await this.database
        .update(importJobs)
        .set({
          status: "ANALYZING",
          messageCount: input.messageCount,
          processedMessageCount: 0,
          errorCode: null,
          errorMessage: null,
          startedAt: now,
          completedAt: null,
          updatedAt: now,
        })
        .where(eq(importJobs.id, existing.id))
        .returning();
      if (retried === undefined) throw new Error("Failed import retry did not return a job.");
      return { job: retried, reused: false };
    }
    return { job: existing, reused: true };
  }

  public async planIncremental(input: {
    ownerId: string;
    knowledgeSpaceId: string;
    conversations: readonly IncomingConversationCheckpoint[];
  }): Promise<IncrementalImportPlan> {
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
    const stored: StoredConversationCheckpoint[] = [];
    for (const conversation of input.conversations) {
      const [existing] = await this.database
        .select({
          id: conversations.id,
          provider: conversations.provider,
          externalId: conversations.externalId,
          contentHash: conversations.contentHash,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.workspaceId, scope.workspaceId),
            eq(conversations.provider, conversation.provider),
            eq(conversations.externalId, conversation.externalId),
          ),
        )
        .limit(1);
      if (existing === undefined || existing.externalId === null) continue;
      const storedMessages = await this.database
        .select({ position: messages.position, contentHash: messages.contentHash })
        .from(messages)
        .where(eq(messages.conversationId, existing.id));
      stored.push({
        id: existing.id,
        provider: existing.provider,
        externalId: existing.externalId,
        contentHash: existing.contentHash,
        messages: storedMessages,
      });
    }
    return planIncrementalImport(input.conversations, stored);
  }

  public async listActiveClaims(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<StoredClaimForAnalysis[] | undefined> {
    const [owned] = await this.database
      .select({ id: knowledgeSpaces.id })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    if (owned === undefined) return undefined;
    const rows = await this.database
      .selectDistinct({
        id: claims.id,
        conceptKey: concepts.normalizedName,
        statement: claims.statement,
        normalizedStatement: claims.normalizedStatement,
        confidence: claims.confidence,
      })
      .from(claims)
      .innerJoin(concepts, eq(claims.conceptId, concepts.id))
      .innerJoin(sources, eq(sources.claimId, claims.id))
      .innerJoin(conversations, eq(sources.conversationId, conversations.id))
      .where(
        and(eq(conversations.knowledgeSpaceId, knowledgeSpaceId), eq(claims.status, "ACTIVE")),
      );
    return rows;
  }

  public async touchImportedConversations(input: {
    ownerId: string;
    conversations: readonly TouchImportConversation[];
  }): Promise<void> {
    const importedAt = new Date();
    for (const conversation of input.conversations) {
      await this.database
        .update(conversations)
        .set({
          title: conversation.title,
          sourceUrl: conversation.sourceUrl,
          metadata: conversation.metadata,
          lastImportedAt: importedAt,
          updatedAt: importedAt,
        })
        .where(
          and(
            eq(conversations.provider, conversation.provider),
            eq(conversations.externalId, conversation.externalId),
            sql`exists (select 1 from ${workspaces} where ${workspaces.id} = ${conversations.workspaceId} and ${workspaces.ownerId} = ${input.ownerId})`,
          ),
        );
    }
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
        const delta = input.plan.conversations.find(
          (item) =>
            item.provider === conversation.provider && item.externalId === conversation.externalId,
        );
        if (delta === undefined)
          throw new Error("Incremental import plan is missing a conversation.");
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
            .for("update")
            .limit(1);
          if (stored === undefined) {
            throw new Error("Conversation upsert did not resolve a row.");
          }
          if (
            delta.previousContentHash !== undefined &&
            stored.contentHash !== delta.previousContentHash
          ) {
            throw new DomainInvariantError(
              "CONVERSATION_REIMPORT_CONFLICT",
              "This conversation changed during import. Import it again to use the latest version.",
            );
          }
          const invalidatedPositions = [...delta.changedPositions, ...delta.removedPositions];
          for (const position of invalidatedPositions) {
            await transaction
              .delete(sources)
              .where(
                and(
                  eq(sources.conversationId, stored.id),
                  lte(sources.startPosition, position),
                  gte(sources.endPosition, position),
                ),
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
            if (embedding === undefined) {
              throw new Error("A new message is missing its embedding.");
            }
            await transaction.insert(messageEmbeddings).values({
              messageId: message.id,
              model: input.embeddingModel,
              contentHash: message.contentHash,
              embedding: [...embedding],
            });
          }
        } else {
          const storedMessages = await transaction
            .select({
              id: messages.id,
              position: messages.position,
              contentHash: messages.contentHash,
            })
            .from(messages)
            .where(eq(messages.conversationId, stored.id));
          const storedByPosition = new Map(
            storedMessages.map((message) => [message.position, message]),
          );
          const incomingPositions = conversation.messages.map((message) => message.position);
          await transaction
            .delete(messages)
            .where(
              and(
                eq(messages.conversationId, stored.id),
                notInArray(messages.position, incomingPositions),
              ),
            );
          for (const message of conversation.messages) {
            const existingMessage = storedByPosition.get(message.position);
            let messageId = existingMessage?.id;
            if (existingMessage === undefined) {
              const [created] = await transaction
                .insert(messages)
                .values({
                  conversationId: stored.id,
                  externalId: message.externalId,
                  position: message.position,
                  role: message.role,
                  content: message.content,
                  contentHash: message.contentHash,
                  providerCreatedAt: message.createdAt,
                  metadata: message.metadata,
                })
                .returning({ id: messages.id });
              messageId = created?.id;
            } else if (existingMessage.contentHash !== message.contentHash) {
              const [updated] = await transaction
                .update(messages)
                .set({
                  externalId: message.externalId,
                  role: message.role,
                  content: message.content,
                  contentHash: message.contentHash,
                  providerCreatedAt: message.createdAt,
                  metadata: message.metadata,
                })
                .where(eq(messages.id, existingMessage.id))
                .returning({ id: messages.id });
              messageId = updated?.id;
            }
            if (messageId === undefined) throw new Error("Message upsert did not return a row.");
            positions.set(message.position, messageId);
            if (existingMessage?.contentHash === message.contentHash) continue;
            if (message.embedding === undefined) {
              throw new Error("A new or changed message is missing its embedding.");
            }
            await transaction
              .insert(messageEmbeddings)
              .values({
                messageId,
                model: input.embeddingModel,
                contentHash: message.contentHash,
                embedding: [...message.embedding],
              })
              .onConflictDoUpdate({
                target: [messageEmbeddings.messageId, messageEmbeddings.model],
                set: {
                  contentHash: message.contentHash,
                  embedding: [...message.embedding],
                  updatedAt: new Date(),
                },
              });
          }
          const importedAt = new Date();
          const [updatedConversation] = await transaction
            .update(conversations)
            .set({
              knowledgeSpaceId: job.knowledgeSpaceId,
              title: conversation.title,
              sourceUrl: conversation.sourceUrl,
              contentHash: conversation.contentHash,
              messageCount: conversation.messages.length,
              lastMessagePosition: conversation.messages.at(-1)?.position,
              providerCreatedAt: conversation.createdAt,
              lastImportedAt: importedAt,
              metadata: conversation.metadata,
              updatedAt: importedAt,
            })
            .where(eq(conversations.id, stored.id))
            .returning({ id: conversations.id });
          if (updatedConversation === undefined) {
            throw new Error("Conversation update did not return a row.");
          }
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
          const [existingSource] = await transaction
            .select({ id: sources.id })
            .from(sources)
            .where(
              and(
                eq(sources.conceptId, stored.id),
                eq(sources.conversationId, conversationId),
                eq(sources.startPosition, startPosition),
                eq(sources.endPosition, Math.max(startPosition, endPosition)),
                eq(sources.extractor, "knowledge-engine"),
                eq(sources.extractorVersion, source.extractorVersion),
              ),
            )
            .limit(1);
          if (existingSource !== undefined) continue;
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

      const claimIds = new Map<string, string>();
      for (const claim of input.claims) {
        const conceptId = conceptIds.get(claim.conceptEngineId);
        const conversationId = conversationIds.get(claim.source.conversationExternalId);
        const positions = messageIds.get(claim.source.conversationExternalId);
        const messageId = positions?.get(claim.source.position);
        if (conceptId === undefined || conversationId === undefined || messageId === undefined) {
          continue;
        }
        const [stored] = await transaction
          .insert(claims)
          .values({
            conceptId,
            statement: claim.statement,
            normalizedStatement: claim.normalizedStatement,
            confidence: claim.confidence,
          })
          .onConflictDoUpdate({
            target: [claims.conceptId, claims.normalizedStatement],
            set: {
              statement: claim.statement,
              confidence: sql`greatest(${claims.confidence}, excluded.confidence)`,
              status: "ACTIVE",
              updatedAt: new Date(),
            },
          })
          .returning();
        if (stored === undefined) throw new Error("Claim upsert did not return a row.");
        claimIds.set(claim.engineId, stored.id);
        const [existingSource] = await transaction
          .select({ id: sources.id })
          .from(sources)
          .where(
            and(
              eq(sources.claimId, stored.id),
              eq(sources.conversationId, conversationId),
              eq(sources.startPosition, claim.source.position),
              eq(sources.endPosition, claim.source.position),
              eq(sources.extractorVersion, claim.source.extractorVersion),
            ),
          )
          .limit(1);
        if (existingSource === undefined) {
          await transaction.insert(sources).values({
            claimId: stored.id,
            conversationId,
            startMessageId: messageId,
            endMessageId: messageId,
            startPosition: claim.source.position,
            endPosition: claim.source.position,
            extractor: "knowledge-engine-claim",
            extractorVersion: claim.source.extractorVersion,
            confidence: claim.confidence,
          });
        }
      }

      const directClaimIds = [
        ...new Set(
          input.conflicts
            .flatMap((conflict) => [conflict.leftClaimRef, conflict.rightClaimRef])
            .filter((reference) => reference.startsWith("db:"))
            .map((reference) => reference.slice(3)),
        ),
      ];
      if (directClaimIds.length > 0) {
        const validRows = await transaction
          .selectDistinct({ id: claims.id })
          .from(claims)
          .innerJoin(sources, eq(sources.claimId, claims.id))
          .innerJoin(conversations, eq(sources.conversationId, conversations.id))
          .where(
            and(
              inArray(claims.id, directClaimIds),
              eq(conversations.knowledgeSpaceId, knowledgeSpaceId),
              eq(claims.status, "ACTIVE"),
            ),
          );
        for (const row of validRows) claimIds.set(`db:${row.id}`, row.id);
      }

      let conflictCount = 0;
      for (const conflict of input.conflicts) {
        const left = claimIds.get(conflict.leftClaimRef);
        const right = claimIds.get(conflict.rightClaimRef);
        if (left === undefined || right === undefined || left === right) continue;
        const [leftClaimId, rightClaimId] = [left, right].sort();
        const [created] = await transaction
          .insert(conflicts)
          .values({
            knowledgeSpaceId,
            leftClaimId: leftClaimId as string,
            rightClaimId: rightClaimId as string,
            confidence: conflict.confidence,
            rationale: conflict.rationale,
            signals: [...conflict.signals],
          })
          .onConflictDoNothing()
          .returning();
        if (created !== undefined) {
          conflictCount += 1;
          await transaction.insert(revisions).values({
            workspaceId: job.workspaceId,
            actorType: "SYSTEM",
            entityType: "Conflict",
            entityId: created.id,
            action: "CREATED",
            currentValue: { status: created.status, confidence: created.confidence },
            reason: "Detected a potential contradiction between source-backed claims.",
          });
        }
      }

      let decisionCount = 0;
      for (const decision of input.decisions ?? []) {
        const conversationId = conversationIds.get(decision.conversationExternalId);
        if (conversationId === undefined) continue;
        const conceptId = decision.conceptEngineId
          ? conceptIds.get(decision.conceptEngineId)
          : undefined;
        const [created] = await transaction
          .insert(decisions)
          .values({
            knowledgeSpaceId,
            conversationId,
            ...(conceptId ? { conceptId } : {}),
            title: decision.title,
            rationale: [...decision.rationale],
            alternatives: [...decision.alternatives],
            confidence: decision.confidence,
            messagePosition: decision.position,
            status: "RECORDED",
          })
          .returning();
        if (created !== undefined) decisionCount += 1;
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
          status: suggestionCount > 0 || conflictCount > 0 ? "REVIEW_REQUIRED" : "COMPLETED",
          processedMessageCount: input.plan.processedMessageCount,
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
        claimCount: input.claims.length,
        conflictCount,
        suggestionCount,
        decisionCount,
      };
    });
  }
}
