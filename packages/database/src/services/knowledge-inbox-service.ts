import { and, eq, inArray, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  assertConfidence,
  assertDistinctRelationship,
  assertSuggestionTransition,
  DomainInvariantError,
} from "../domain/invariants.js";
import { planKnowledgeReview } from "../domain/knowledge-review.js";
import {
  concepts,
  conceptSpaces,
  knowledgeSpaces,
  knowledgeSuggestions,
  relationships,
  revisions,
  workspaces,
  type KnowledgeSuggestion,
} from "../schema/index.js";
import { applyConceptMerge } from "./merge-concepts.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
type SuggestionType = KnowledgeSuggestion["type"];
type RelationshipType = (typeof relationships.$inferInsert)["relationshipType"];

const RELATIONSHIP_TYPES = new Set<RelationshipType>([
  "PART_OF",
  "PARENT_OF",
  "PREREQUISITE_OF",
  "RELATED_TO",
  "USED_FOR",
  "DEPENDS_ON",
  "IMPLEMENTS",
  "CONTRASTS_WITH",
  "MENTIONED_WITH",
]);

interface OwnedSuggestion {
  suggestion: KnowledgeSuggestion;
  workspaceId: string;
}

export interface CreateKnowledgeSuggestionInput {
  knowledgeSpaceId: string;
  deduplicationKey?: string;
  type: SuggestionType;
  subjectConceptId?: string;
  candidateConceptId?: string;
  confidence: number;
  rationale: string;
  payload?: Record<string, unknown>;
}

export interface EditKnowledgeSuggestionInput {
  ownerId: string;
  userId: string;
  suggestionId: string;
  candidateConceptId?: string | null;
  confidence?: number;
  rationale?: string;
  payload?: Record<string, unknown>;
}

export interface ReviewKnowledgeSuggestionInput {
  ownerId: string;
  userId: string;
  suggestionId: string;
  decision: "ACCEPTED" | "REJECTED" | "IGNORED";
  candidateConceptId?: string;
  payload?: Record<string, unknown>;
  reason?: string;
}

function relationshipTypeFromPayload(
  payload: Readonly<Record<string, unknown>>,
  fallback: RelationshipType,
): RelationshipType {
  const value = payload.relationshipType;
  if (value === undefined) {
    return fallback;
  }
  if (typeof value === "string" && RELATIONSHIP_TYPES.has(value as RelationshipType)) {
    return value as RelationshipType;
  }
  throw new DomainInvariantError(
    "RELATIONSHIP_TYPE_INVALID",
    "The suggested relationship type is not supported.",
  );
}

function assertReviewer(ownerId: string, userId: string): void {
  if (ownerId !== userId) {
    throw new DomainInvariantError(
      "SUGGESTION_REVIEWER_UNAUTHORIZED",
      "Only the workspace owner can review knowledge suggestions.",
    );
  }
}

function revisionValue(suggestion: KnowledgeSuggestion): Record<string, unknown> {
  return {
    status: suggestion.status,
    type: suggestion.type,
    deduplicationKey: suggestion.deduplicationKey,
    subjectConceptId: suggestion.subjectConceptId,
    candidateConceptId: suggestion.candidateConceptId,
    confidence: suggestion.confidence,
    rationale: suggestion.rationale,
    payload: suggestion.payload,
  };
}

export class KnowledgeInboxService {
  public constructor(private readonly database: Database) {}

  public async create(input: CreateKnowledgeSuggestionInput): Promise<KnowledgeSuggestion> {
    assertConfidence(input.confidence);
    if (input.deduplicationKey !== undefined && input.deduplicationKey.trim().length === 0) {
      throw new DomainInvariantError(
        "SUGGESTION_DEDUPLICATION_KEY_INVALID",
        "A suggestion deduplication key cannot be blank.",
      );
    }
    if (input.rationale.trim().length === 0) {
      throw new DomainInvariantError(
        "SUGGESTION_RATIONALE_REQUIRED",
        "A knowledge suggestion requires a rationale.",
      );
    }
    return this.database.transaction(async (transaction) => {
      const [space] = await transaction
        .select({ workspaceId: knowledgeSpaces.workspaceId })
        .from(knowledgeSpaces)
        .where(eq(knowledgeSpaces.id, input.knowledgeSpaceId))
        .limit(1);
      if (space === undefined) {
        throw new DomainInvariantError(
          "KNOWLEDGE_SPACE_NOT_FOUND",
          "The target knowledge space does not exist.",
        );
      }
      const conceptIds = [input.subjectConceptId, input.candidateConceptId].filter(
        (id): id is string => id !== undefined,
      );
      if (conceptIds.length > 0) {
        await this.assertConceptsInWorkspace(transaction, space.workspaceId, conceptIds);
      }
      if (input.deduplicationKey !== undefined) {
        const [inserted] = await transaction
          .insert(knowledgeSuggestions)
          .values({ ...input, payload: input.payload ?? {} })
          .onConflictDoNothing({
            target: [knowledgeSuggestions.knowledgeSpaceId, knowledgeSuggestions.deduplicationKey],
            where: sql`status = 'PENDING' and deduplication_key is not null`,
          })
          .returning();
        if (inserted !== undefined) {
          await this.recordSuggestionCreated(transaction, space.workspaceId, inserted);
          return inserted;
        }
        const [existing] = await transaction
          .select()
          .from(knowledgeSuggestions)
          .where(
            and(
              eq(knowledgeSuggestions.knowledgeSpaceId, input.knowledgeSpaceId),
              eq(knowledgeSuggestions.deduplicationKey, input.deduplicationKey),
              eq(knowledgeSuggestions.status, "PENDING"),
            ),
          )
          .limit(1);
        if (existing === undefined) {
          throw new Error("Knowledge suggestion deduplication did not resolve a row.");
        }
        return existing;
      }
      const [suggestion] = await transaction
        .insert(knowledgeSuggestions)
        .values({ ...input, payload: input.payload ?? {} })
        .returning();
      if (suggestion === undefined) {
        throw new Error("Knowledge suggestion insert did not return a row.");
      }
      await this.recordSuggestionCreated(transaction, space.workspaceId, suggestion);
      return suggestion;
    });
  }

  public async listPending(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<KnowledgeSuggestion[]> {
    const rows = await this.database
      .select({ suggestion: knowledgeSuggestions })
      .from(knowledgeSuggestions)
      .innerJoin(knowledgeSpaces, eq(knowledgeSuggestions.knowledgeSpaceId, knowledgeSpaces.id))
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaces.ownerId, ownerId),
          eq(knowledgeSpaces.id, knowledgeSpaceId),
          eq(knowledgeSuggestions.status, "PENDING"),
        ),
      )
      .orderBy(sql`${knowledgeSuggestions.confidence} desc`, knowledgeSuggestions.createdAt);
    return rows.map((row) => row.suggestion);
  }

  public async edit(input: EditKnowledgeSuggestionInput): Promise<KnowledgeSuggestion> {
    assertReviewer(input.ownerId, input.userId);
    if (input.confidence !== undefined) {
      assertConfidence(input.confidence);
    }
    if (input.rationale !== undefined && input.rationale.trim().length === 0) {
      throw new DomainInvariantError(
        "SUGGESTION_RATIONALE_REQUIRED",
        "A knowledge suggestion requires a rationale.",
      );
    }

    return this.database.transaction(async (transaction) => {
      const owned = await this.findOwnedForUpdate(transaction, input.ownerId, input.suggestionId);
      if (input.candidateConceptId !== undefined && input.candidateConceptId !== null) {
        await this.assertConceptsInWorkspace(transaction, owned.workspaceId, [
          input.candidateConceptId,
        ]);
      }
      const patch = {
        ...(input.candidateConceptId === undefined
          ? {}
          : { candidateConceptId: input.candidateConceptId }),
        ...(input.confidence === undefined ? {} : { confidence: input.confidence }),
        ...(input.rationale === undefined ? {} : { rationale: input.rationale }),
        ...(input.payload === undefined ? {} : { payload: input.payload }),
        updatedAt: new Date(),
      };
      const [updated] = await transaction
        .update(knowledgeSuggestions)
        .set(patch)
        .where(eq(knowledgeSuggestions.id, input.suggestionId))
        .returning();
      if (updated === undefined) {
        throw new Error("Knowledge suggestion edit did not return a row.");
      }

      await transaction.insert(revisions).values({
        workspaceId: owned.workspaceId,
        actorType: "USER",
        actorUserId: input.userId,
        entityType: "KnowledgeSuggestion",
        entityId: updated.id,
        action: "UPDATED",
        previousValue: revisionValue(owned.suggestion),
        currentValue: revisionValue(updated),
        reason: "User edited a pending knowledge suggestion.",
      });
      return updated;
    });
  }

  public async review(input: ReviewKnowledgeSuggestionInput): Promise<KnowledgeSuggestion> {
    assertReviewer(input.ownerId, input.userId);
    return this.database.transaction(async (transaction) => {
      const owned = await this.findOwnedForUpdate(transaction, input.ownerId, input.suggestionId);
      const plan = planKnowledgeReview(owned.suggestion, input);

      if (input.decision === "ACCEPTED") {
        await this.applyAcceptedSuggestion(
          transaction,
          owned,
          input.userId,
          plan.candidateConceptId,
          plan.payload,
        );
      }

      const reviewedAt = new Date();
      const [updated] = await transaction
        .update(knowledgeSuggestions)
        .set({
          status: input.decision,
          candidateConceptId: plan.candidateConceptId,
          payload: plan.payload,
          reviewedByUserId: input.userId,
          reviewedAt,
          updatedAt: reviewedAt,
        })
        .where(eq(knowledgeSuggestions.id, input.suggestionId))
        .returning();
      if (updated === undefined) {
        throw new Error("Knowledge suggestion review did not return a row.");
      }

      await transaction.insert(revisions).values({
        workspaceId: owned.workspaceId,
        actorType: "USER",
        actorUserId: input.userId,
        entityType: "KnowledgeSuggestion",
        entityId: updated.id,
        action: "UPDATED",
        previousValue: revisionValue(owned.suggestion),
        currentValue: revisionValue(updated),
        reason:
          input.reason ??
          (plan.corrected
            ? `User corrected and ${input.decision.toLowerCase()} the suggestion.`
            : `User ${input.decision.toLowerCase()} the suggestion.`),
      });
      return updated;
    });
  }

  private async findOwnedForUpdate(
    transaction: Transaction,
    ownerId: string,
    suggestionId: string,
  ): Promise<OwnedSuggestion> {
    const [owned] = await transaction
      .select({ suggestion: knowledgeSuggestions, workspaceId: workspaces.id })
      .from(knowledgeSuggestions)
      .innerJoin(knowledgeSpaces, eq(knowledgeSuggestions.knowledgeSpaceId, knowledgeSpaces.id))
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSuggestions.id, suggestionId), eq(workspaces.ownerId, ownerId)))
      .for("update")
      .limit(1);
    if (owned === undefined) {
      throw new DomainInvariantError(
        "SUGGESTION_NOT_FOUND",
        "The knowledge suggestion was not found in the owned workspace.",
      );
    }
    assertSuggestionTransition(owned.suggestion.status, "ACCEPTED");
    return owned;
  }

  private async assertConceptsInWorkspace(
    transaction: Transaction,
    workspaceId: string,
    conceptIds: readonly string[],
  ): Promise<void> {
    const uniqueIds = [...new Set(conceptIds)];
    const rows = await transaction
      .select({ id: concepts.id, status: concepts.status })
      .from(concepts)
      .where(and(eq(concepts.workspaceId, workspaceId), inArray(concepts.id, uniqueIds)));
    if (rows.length !== uniqueIds.length || rows.some((row) => row.status === "MERGED")) {
      throw new DomainInvariantError(
        "SUGGESTION_CONCEPT_SCOPE_INVALID",
        "Suggestion concepts must belong to the same owned workspace.",
      );
    }
  }

  private async recordSuggestionCreated(
    transaction: Transaction,
    workspaceId: string,
    suggestion: KnowledgeSuggestion,
  ): Promise<void> {
    await transaction.insert(revisions).values({
      workspaceId,
      actorType: "SYSTEM",
      entityType: "KnowledgeSuggestion",
      entityId: suggestion.id,
      action: "CREATED",
      currentValue: revisionValue(suggestion),
      reason: "The knowledge engine created an idempotent review suggestion.",
    });
  }

  private async applyAcceptedSuggestion(
    transaction: Transaction,
    owned: OwnedSuggestion,
    userId: string,
    candidateConceptId: string | null | undefined,
    payload: Record<string, unknown>,
  ): Promise<void> {
    const suggestion = owned.suggestion;
    const subjectConceptId = suggestion.subjectConceptId;
    if (subjectConceptId === null) {
      throw new DomainInvariantError(
        "SUGGESTION_SUBJECT_REQUIRED",
        "An accepted knowledge suggestion requires a subject concept.",
      );
    }

    if (suggestion.type === "NEW_CONCEPT") {
      await this.assertConceptsInWorkspace(transaction, owned.workspaceId, [subjectConceptId]);
      await transaction
        .insert(conceptSpaces)
        .values({ conceptId: subjectConceptId, knowledgeSpaceId: suggestion.knowledgeSpaceId })
        .onConflictDoNothing();
      return;
    }

    if (candidateConceptId === null || candidateConceptId === undefined) {
      throw new DomainInvariantError(
        "SUGGESTION_CANDIDATE_REQUIRED",
        `${suggestion.type} requires a candidate concept.`,
      );
    }
    await this.assertConceptsInWorkspace(transaction, owned.workspaceId, [
      subjectConceptId,
      candidateConceptId,
    ]);

    switch (suggestion.type) {
      case "MERGE_CONCEPT":
        await applyConceptMerge(transaction, {
          workspaceId: owned.workspaceId,
          currentSuggestionId: owned.suggestion.id,
          userId,
          sourceConceptId: subjectConceptId,
          targetConceptId: candidateConceptId,
        });
        return;
      case "MOVE_CONCEPT":
        await this.moveConcept(transaction, owned, userId, subjectConceptId, candidateConceptId);
        return;
      case "NEW_RELATIONSHIP":
        await this.acceptRelationship(
          transaction,
          owned,
          userId,
          subjectConceptId,
          candidateConceptId,
          relationshipTypeFromPayload(payload, "RELATED_TO"),
        );
        return;
      default:
        throw new DomainInvariantError(
          "SUGGESTION_TYPE_UNSUPPORTED",
          `Suggestion type ${suggestion.type} cannot be accepted by this service.`,
        );
    }
  }

  private async acceptRelationship(
    transaction: Transaction,
    owned: OwnedSuggestion,
    userId: string,
    sourceConceptId: string,
    targetConceptId: string,
    relationshipType: RelationshipType,
  ): Promise<void> {
    assertDistinctRelationship(sourceConceptId, targetConceptId);
    const [relationship] = await transaction
      .insert(relationships)
      .values({
        knowledgeSpaceId: owned.suggestion.knowledgeSpaceId,
        sourceConceptId,
        targetConceptId,
        relationshipType,
        confidence: owned.suggestion.confidence,
        createdBy: "USER",
        createdByUserId: userId,
        status: "ACCEPTED",
      })
      .onConflictDoUpdate({
        target: [
          relationships.knowledgeSpaceId,
          relationships.sourceConceptId,
          relationships.targetConceptId,
          relationships.relationshipType,
        ],
        set: {
          confidence: owned.suggestion.confidence,
          createdBy: "USER",
          createdByUserId: userId,
          status: "ACCEPTED",
          updatedAt: new Date(),
        },
      })
      .returning();
    if (relationship === undefined) {
      throw new Error("Relationship acceptance did not return a row.");
    }
    await transaction.insert(revisions).values({
      workspaceId: owned.workspaceId,
      actorType: "USER",
      actorUserId: userId,
      entityType: "Relationship",
      entityId: relationship.id,
      action: "UPDATED",
      currentValue: {
        sourceConceptId,
        targetConceptId,
        relationshipType,
        status: "ACCEPTED",
      },
      reason: "User accepted a relationship suggestion.",
    });
  }

  private async moveConcept(
    transaction: Transaction,
    owned: OwnedSuggestion,
    userId: string,
    conceptId: string,
    parentConceptId: string,
  ): Promise<void> {
    assertDistinctRelationship(conceptId, parentConceptId);
    const previousParents = await transaction
      .select({ parentConceptId: relationships.targetConceptId })
      .from(relationships)
      .where(
        and(
          eq(relationships.knowledgeSpaceId, owned.suggestion.knowledgeSpaceId),
          eq(relationships.sourceConceptId, conceptId),
          eq(relationships.relationshipType, "PART_OF"),
          eq(relationships.status, "ACCEPTED"),
        ),
      );
    await transaction
      .update(relationships)
      .set({ status: "REJECTED", updatedAt: new Date() })
      .where(
        and(
          eq(relationships.knowledgeSpaceId, owned.suggestion.knowledgeSpaceId),
          eq(relationships.sourceConceptId, conceptId),
          eq(relationships.relationshipType, "PART_OF"),
          eq(relationships.status, "ACCEPTED"),
        ),
      );
    const [relationship] = await transaction
      .insert(relationships)
      .values({
        knowledgeSpaceId: owned.suggestion.knowledgeSpaceId,
        sourceConceptId: conceptId,
        targetConceptId: parentConceptId,
        relationshipType: "PART_OF",
        confidence: owned.suggestion.confidence,
        createdBy: "USER",
        createdByUserId: userId,
        status: "ACCEPTED",
      })
      .onConflictDoUpdate({
        target: [
          relationships.knowledgeSpaceId,
          relationships.sourceConceptId,
          relationships.targetConceptId,
          relationships.relationshipType,
        ],
        set: {
          confidence: owned.suggestion.confidence,
          status: "ACCEPTED",
          createdBy: "USER",
          createdByUserId: userId,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (relationship === undefined) {
      throw new Error("Concept move did not return a relationship row.");
    }
    await transaction.insert(revisions).values({
      workspaceId: owned.workspaceId,
      actorType: "USER",
      actorUserId: userId,
      entityType: "Concept",
      entityId: conceptId,
      action: "MOVED",
      previousValue: { parentConceptIds: previousParents.map((item) => item.parentConceptId) },
      currentValue: { parentConceptId },
      reason: "User accepted or corrected a concept placement.",
    });
  }
}
