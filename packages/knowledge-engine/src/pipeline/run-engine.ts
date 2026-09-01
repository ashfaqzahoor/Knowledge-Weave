import type { NormalizedConversation } from "@conversation-knowledge/importers";

import { compareClaims, detectPotentialConflicts } from "../claims/detect-conflicts.js";
import { extractClaims } from "../claims/extract-claims.js";

import { consolidateConcepts } from "../deduplication/consolidate-concepts.js";
import { extractConceptCandidates } from "../extraction/extract-concepts.js";
import { rankHierarchyCandidates } from "../hierarchy/rank-parents.js";
import { inferRelationships } from "../relationships/infer-relationships.js";
import { segmentConversations } from "../segmentation/segment-conversations.js";
import { compareConceptCandidates } from "../similarity/compare-candidates.js";
import type { KnowledgeEngineResult } from "../types.js";
import { KNOWLEDGE_ENGINE_VERSION } from "../version.js";

export function runKnowledgeEngine(
  conversations: readonly NormalizedConversation[],
): KnowledgeEngineResult {
  const segments = segmentConversations(conversations);
  const conceptCandidates = extractConceptCandidates(conversations, segments);
  const similarities = compareConceptCandidates(conceptCandidates);
  const consolidation = consolidateConcepts(conceptCandidates, similarities);
  const relationshipResult = inferRelationships(
    conceptCandidates,
    consolidation.candidateToConceptId,
  );
  const rootCandidate = conceptCandidates.find((candidate) =>
    candidate.signals.includes("knowledge-space-metadata"),
  );
  const rootConceptId =
    rootCandidate === undefined
      ? undefined
      : consolidation.candidateToConceptId.get(rootCandidate.id);
  const hierarchyCandidates = rankHierarchyCandidates(
    consolidation.concepts,
    rootConceptId,
    relationshipResult.cooccurrence,
    segments,
  );
  const claims = extractClaims(conversations, consolidation.concepts);
  const claimSimilarities = compareClaims(claims);
  const conflictCandidates = detectPotentialConflicts(claims);

  return {
    engineVersion: KNOWLEDGE_ENGINE_VERSION,
    segments,
    conceptCandidates,
    similarities,
    duplicateCandidates: consolidation.duplicateCandidates,
    concepts: consolidation.concepts,
    relationships: relationshipResult.relationships,
    hierarchyCandidates,
    claims,
    claimSimilarities,
    conflictCandidates,
  };
}
