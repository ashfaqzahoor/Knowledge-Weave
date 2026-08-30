import { and, eq, inArray, ne, or, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import { assertMergeTarget, DomainInvariantError } from "../domain/invariants.js";
import {
  claims,
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  knowledgeSuggestions,
  notes,
  relationships,
  revisions,
  sources,
  tasks,
  type KnowledgeSuggestion,
} from "../schema/index.js";

type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface ApplyConceptMergeInput {
  workspaceId: string;
  currentSuggestionId: string;
  userId: string;
  sourceConceptId: string;
  targetConceptId: string;
}

function suggestionRevisionValue(suggestion: KnowledgeSuggestion): Record<string, unknown> {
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

async function migrateRelationships(
  transaction: Transaction,
  sourceConceptId: string,
  targetConceptId: string,
): Promise<void> {
  await transaction.execute(sql`
    insert into ${relationships} (
      id, knowledge_space_id, source_concept_id, target_concept_id, relationship_type,
      confidence, created_by, created_by_user_id, status, created_at, updated_at
    )
    select
      gen_random_uuid(), knowledge_space_id,
      case when source_concept_id = ${sourceConceptId} then ${targetConceptId} else source_concept_id end,
      case when target_concept_id = ${sourceConceptId} then ${targetConceptId} else target_concept_id end,
      relationship_type, confidence, created_by, created_by_user_id, status, created_at, now()
    from ${relationships}
    where (source_concept_id = ${sourceConceptId} or target_concept_id = ${sourceConceptId})
      and case when source_concept_id = ${sourceConceptId} then ${targetConceptId} else source_concept_id end
        <> case when target_concept_id = ${sourceConceptId} then ${targetConceptId} else target_concept_id end
    on conflict (knowledge_space_id, source_concept_id, target_concept_id, relationship_type)
    do update set
      confidence = greatest(${relationships.confidence}, excluded.confidence),
      updated_at = now()
  `);
  await transaction
    .delete(relationships)
    .where(
      or(
        eq(relationships.sourceConceptId, sourceConceptId),
        eq(relationships.targetConceptId, sourceConceptId),
      ),
    );
}

async function migrateSuggestions(
  transaction: Transaction,
  input: ApplyConceptMergeInput,
): Promise<void> {
  await transaction
    .update(knowledgeSuggestions)
    .set({
      subjectConceptId: sql`case when ${knowledgeSuggestions.subjectConceptId} = ${input.sourceConceptId} then ${input.targetConceptId} else ${knowledgeSuggestions.subjectConceptId} end`,
      candidateConceptId: sql`case when ${knowledgeSuggestions.candidateConceptId} = ${input.sourceConceptId} then ${input.targetConceptId} else ${knowledgeSuggestions.candidateConceptId} end`,
      updatedAt: new Date(),
    })
    .where(
      and(
        ne(knowledgeSuggestions.id, input.currentSuggestionId),
        eq(knowledgeSuggestions.status, "PENDING"),
        or(
          eq(knowledgeSuggestions.subjectConceptId, input.sourceConceptId),
          eq(knowledgeSuggestions.candidateConceptId, input.sourceConceptId),
        ),
      ),
    );
  const ignoredAt = new Date();
  const automaticallyIgnored = await transaction
    .update(knowledgeSuggestions)
    .set({
      status: "IGNORED",
      reviewedByUserId: input.userId,
      reviewedAt: ignoredAt,
      updatedAt: ignoredAt,
    })
    .where(
      and(
        ne(knowledgeSuggestions.id, input.currentSuggestionId),
        eq(knowledgeSuggestions.status, "PENDING"),
        sql`${knowledgeSuggestions.subjectConceptId} = ${knowledgeSuggestions.candidateConceptId}`,
        eq(knowledgeSuggestions.subjectConceptId, input.targetConceptId),
      ),
    )
    .returning();
  if (automaticallyIgnored.length > 0) {
    await transaction.insert(revisions).values(
      automaticallyIgnored.map((suggestion) => ({
        workspaceId: input.workspaceId,
        actorType: "USER" as const,
        actorUserId: input.userId,
        entityType: "KnowledgeSuggestion",
        entityId: suggestion.id,
        action: "UPDATED" as const,
        previousValue: {
          status: "PENDING",
          subjectConceptId: suggestion.subjectConceptId,
          candidateConceptId: suggestion.candidateConceptId,
        },
        currentValue: suggestionRevisionValue(suggestion),
        reason: "The accepted merge made this pending suggestion self-referential.",
      })),
    );
  }
}

export async function applyConceptMerge(
  transaction: Transaction,
  input: ApplyConceptMergeInput,
): Promise<void> {
  assertMergeTarget(input.sourceConceptId, input.targetConceptId);
  const mergeConcepts = await transaction
    .select()
    .from(concepts)
    .where(inArray(concepts.id, [input.sourceConceptId, input.targetConceptId]))
    .for("update")
    .limit(2);
  const sourceConcept = mergeConcepts.find((concept) => concept.id === input.sourceConceptId);
  const targetConcept = mergeConcepts.find((concept) => concept.id === input.targetConceptId);
  if (
    sourceConcept === undefined ||
    targetConcept === undefined ||
    sourceConcept.status === "MERGED" ||
    targetConcept.status === "MERGED"
  ) {
    throw new DomainInvariantError(
      "CONCEPT_MERGE_SOURCE_INVALID",
      "The merge source and target must both be unmerged concepts.",
    );
  }

  await transaction.execute(sql`
    insert into ${conceptSpaces} (concept_id, knowledge_space_id, created_at)
    select ${input.targetConceptId}, knowledge_space_id, now()
    from ${conceptSpaces}
    where concept_id = ${input.sourceConceptId}
    on conflict (concept_id, knowledge_space_id) do nothing
  `);
  await transaction
    .update(sources)
    .set({ conceptId: input.targetConceptId })
    .where(eq(sources.conceptId, input.sourceConceptId));
  await transaction
    .update(claims)
    .set({ conceptId: input.targetConceptId, updatedAt: new Date() })
    .where(eq(claims.conceptId, input.sourceConceptId));
  await transaction
    .update(notes)
    .set({ conceptId: input.targetConceptId, updatedAt: new Date() })
    .where(eq(notes.conceptId, input.sourceConceptId));
  await transaction
    .update(tasks)
    .set({ conceptId: input.targetConceptId, updatedAt: new Date() })
    .where(eq(tasks.conceptId, input.sourceConceptId));
  await migrateRelationships(transaction, input.sourceConceptId, input.targetConceptId);
  await transaction.delete(conceptSpaces).where(eq(conceptSpaces.conceptId, input.sourceConceptId));
  await transaction
    .delete(conceptEmbeddings)
    .where(inArray(conceptEmbeddings.conceptId, [input.sourceConceptId, input.targetConceptId]));
  await migrateSuggestions(transaction, input);

  const [merged] = await transaction
    .update(concepts)
    .set({ status: "MERGED", mergedIntoId: input.targetConceptId, updatedAt: new Date() })
    .where(eq(concepts.id, input.sourceConceptId))
    .returning();
  if (merged === undefined) {
    throw new Error("Concept merge did not return the source row.");
  }
  await transaction.insert(revisions).values({
    workspaceId: input.workspaceId,
    actorType: "USER",
    actorUserId: input.userId,
    entityType: "Concept",
    entityId: input.sourceConceptId,
    action: "MERGED",
    previousValue: { status: sourceConcept.status, mergedIntoId: sourceConcept.mergedIntoId },
    currentValue: { status: "MERGED", mergedIntoId: input.targetConceptId },
    reason: "User accepted or corrected a concept merge suggestion; provenance was reassociated.",
  });
}
