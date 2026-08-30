import { uniqueSources } from "../provenance/sources.js";
import { roundScore, stableId } from "../text/terms.js";
import {
  DEFAULT_CONFIDENCE_POLICY,
  recommendConfidenceAction,
  validateConfidencePolicy,
} from "../confidence/policy.js";
import type {
  ConfidencePolicy,
  KnowledgeConcept,
  KnowledgeEngineResult,
  KnowledgeSuggestionDraft,
  KnowledgeSuggestionType,
} from "../types.js";

function rationale(type: KnowledgeSuggestionType, signals: readonly string[]): string {
  const action = {
    NEW_CONCEPT: "Create a source-backed concept",
    MERGE_CONCEPT: "Review a possible duplicate concept",
    MOVE_CONCEPT: "Review a possible parent placement",
    NEW_RELATIONSHIP: "Review a source-backed concept relationship",
  }[type];
  return `${action}. Evidence: ${signals.join(", ")}.`;
}

function conceptConfidence(
  concept: KnowledgeConcept,
  result: KnowledgeEngineResult,
): { confidence: number; signals: string[] } {
  const candidates = result.conceptCandidates.filter((candidate) =>
    concept.candidateIds.includes(candidate.id),
  );
  const extractionScore = Math.max(0, ...candidates.map((candidate) => candidate.score));
  const messageSources = concept.sources.filter((source) => source.origin === "messages");
  const providerCount = new Set(concept.sources.map((source) => source.provider)).size;
  const evidenceBreadth = Math.min(1, messageSources.length / 3);
  const providerBreadth = Math.min(1, providerCount / 2);
  const confidence = roundScore(
    extractionScore * 0.55 + evidenceBreadth * 0.25 + providerBreadth * 0.2,
  );

  return {
    confidence,
    signals: [
      `extraction-score:${roundScore(extractionScore)}`,
      `message-sources:${messageSources.length}`,
      `providers:${providerCount}`,
    ],
  };
}

function chooseMergeDirection(
  left: KnowledgeConcept,
  right: KnowledgeConcept,
): { source: KnowledgeConcept; target: KnowledgeConcept } {
  const compare =
    right.sources.length - left.sources.length ||
    right.aliases.length - left.aliases.length ||
    left.normalizedName.localeCompare(right.normalizedName);
  return compare > 0 ? { source: left, target: right } : { source: right, target: left };
}

function makeDraft(
  input: Omit<KnowledgeSuggestionDraft, "id" | "recommendation">,
  policy: ConfidencePolicy,
): KnowledgeSuggestionDraft {
  const identity = [
    input.type,
    input.subjectConceptId,
    input.candidateConceptId ?? "none",
    JSON.stringify(input.payload),
  ].join(":");
  return {
    ...input,
    id: stableId("suggestion", identity),
    recommendation: recommendConfidenceAction(input.type, input.confidence, policy),
  };
}

export function generateKnowledgeSuggestions(
  result: KnowledgeEngineResult,
  policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
): KnowledgeSuggestionDraft[] {
  validateConfidencePolicy(policy);
  const conceptsById = new Map(result.concepts.map((concept) => [concept.id, concept]));
  const candidateToConcept = new Map(
    result.concepts.flatMap((concept) =>
      concept.candidateIds.map((candidateId) => [candidateId, concept.id] as const),
    ),
  );
  const drafts: KnowledgeSuggestionDraft[] = [];

  for (const concept of result.concepts) {
    const scored = conceptConfidence(concept, result);
    drafts.push(
      makeDraft(
        {
          type: "NEW_CONCEPT",
          subjectConceptId: concept.id,
          confidence: scored.confidence,
          rationale: rationale("NEW_CONCEPT", scored.signals),
          signals: scored.signals,
          sources: concept.sources,
          payload: { canonicalName: concept.name, aliases: concept.aliases },
        },
        policy,
      ),
    );
  }

  for (const duplicate of result.duplicateCandidates) {
    const leftConceptId = candidateToConcept.get(duplicate.leftCandidateId);
    const rightConceptId = candidateToConcept.get(duplicate.rightCandidateId);
    if (
      leftConceptId === undefined ||
      rightConceptId === undefined ||
      leftConceptId === rightConceptId
    ) {
      continue;
    }
    const left = conceptsById.get(leftConceptId);
    const right = conceptsById.get(rightConceptId);
    if (left === undefined || right === undefined) {
      continue;
    }
    const { source, target } = chooseMergeDirection(left, right);
    const signals = [...duplicate.signals, `engine-recommendation:${duplicate.recommendation}`];
    drafts.push(
      makeDraft(
        {
          type: "MERGE_CONCEPT",
          subjectConceptId: source.id,
          candidateConceptId: target.id,
          confidence: duplicate.confidence,
          rationale: rationale("MERGE_CONCEPT", signals),
          signals,
          sources: uniqueSources([...source.sources, ...target.sources]),
          payload: { sourceName: source.name, targetName: target.name },
        },
        policy,
      ),
    );
  }

  const bestParentByConcept = new Map<string, (typeof result.hierarchyCandidates)[number]>();
  for (const candidate of result.hierarchyCandidates) {
    const current = bestParentByConcept.get(candidate.conceptId);
    if (
      current === undefined ||
      candidate.confidence > current.confidence ||
      (candidate.confidence === current.confidence &&
        candidate.parentConceptId.localeCompare(current.parentConceptId) < 0)
    ) {
      bestParentByConcept.set(candidate.conceptId, candidate);
    }
  }
  for (const candidate of bestParentByConcept.values()) {
    drafts.push(
      makeDraft(
        {
          type: "MOVE_CONCEPT",
          subjectConceptId: candidate.conceptId,
          candidateConceptId: candidate.parentConceptId,
          confidence: candidate.confidence,
          rationale: rationale("MOVE_CONCEPT", candidate.signals),
          signals: candidate.signals,
          sources: candidate.sources,
          payload: { relationshipType: "PART_OF" },
        },
        policy,
      ),
    );
  }

  for (const relationship of result.relationships) {
    drafts.push(
      makeDraft(
        {
          type: "NEW_RELATIONSHIP",
          subjectConceptId: relationship.sourceConceptId,
          candidateConceptId: relationship.targetConceptId,
          confidence: relationship.confidence,
          rationale: rationale("NEW_RELATIONSHIP", relationship.signals),
          signals: relationship.signals,
          sources: relationship.sources,
          payload: { relationshipType: relationship.type },
        },
        policy,
      ),
    );
  }

  return drafts.sort(
    (left, right) =>
      right.confidence - left.confidence ||
      left.type.localeCompare(right.type) ||
      left.id.localeCompare(right.id),
  );
}
