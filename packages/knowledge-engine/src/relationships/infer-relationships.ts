import { uniqueSources } from "../provenance/sources.js";
import { roundScore } from "../text/terms.js";
import type { ConceptCandidate, EngineSourceReference, KnowledgeRelationship } from "../types.js";

interface RelationshipResult {
  relationships: KnowledgeRelationship[];
  cooccurrence: ReadonlyMap<string, number>;
}

function pairKey(left: string, right: string): string {
  return [left, right].sort().join("|");
}

export function inferRelationships(
  candidates: readonly ConceptCandidate[],
  candidateToConceptId: ReadonlyMap<string, string>,
): RelationshipResult {
  const candidateSources = new Map<
    string,
    { candidateIds: string[]; source: EngineSourceReference }
  >();
  for (const candidate of candidates) {
    for (const source of candidate.sources) {
      const key = [
        source.origin,
        source.conversationExternalId,
        source.messageStart ?? "metadata",
        source.messageEnd ?? "metadata",
      ].join(":");
      const group = candidateSources.get(key) ?? { candidateIds: [], source };
      group.candidateIds.push(candidate.id);
      candidateSources.set(key, group);
    }
  }

  const cooccurrence = new Map<string, number>();
  const sourcesByPair = new Map<string, EngineSourceReference[]>();

  for (const group of candidateSources.values()) {
    const conceptIds = [
      ...new Set(
        group.candidateIds
          .map((candidateId) => candidateToConceptId.get(candidateId))
          .filter((conceptId): conceptId is string => conceptId !== undefined),
      ),
    ].sort();

    for (const [leftIndex, left] of conceptIds.entries()) {
      for (const right of conceptIds.slice(leftIndex + 1)) {
        const key = pairKey(left, right);
        cooccurrence.set(key, (cooccurrence.get(key) ?? 0) + 1);
        const sources = sourcesByPair.get(key) ?? [];
        sources.push(group.source);
        sourcesByPair.set(key, sources);
      }
    }
  }

  const relationships = [...cooccurrence.entries()]
    .map(([key, count]): KnowledgeRelationship => {
      const [sourceConceptId, targetConceptId] = key.split("|") as [string, string];
      return {
        sourceConceptId,
        targetConceptId,
        type: "RELATED_TO",
        confidence: roundScore(0.5 + Math.min(count, 4) * 0.1),
        sources: uniqueSources(sourcesByPair.get(key) ?? []),
        signals: ["segment-cooccurrence", `shared-segments:${count}`],
      };
    })
    .sort((left, right) =>
      `${left.sourceConceptId}:${left.targetConceptId}`.localeCompare(
        `${right.sourceConceptId}:${right.targetConceptId}`,
      ),
    );

  return { relationships, cooccurrence };
}

export function conceptPairKey(left: string, right: string): string {
  return pairKey(left, right);
}
