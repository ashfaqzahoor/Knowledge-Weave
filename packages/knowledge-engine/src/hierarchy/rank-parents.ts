import { conceptPairKey } from "../relationships/infer-relationships.js";
import { uniqueSources } from "../provenance/sources.js";
import { normalizeConceptName, roundScore } from "../text/terms.js";
import type { HierarchyCandidate, KnowledgeConcept, KnowledgeSegment } from "../types.js";

function evidenceCount(concept: KnowledgeConcept): number {
  return concept.sources.length;
}

function lexicalHierarchySignal(
  child: KnowledgeConcept,
  parent: KnowledgeConcept,
  segments: readonly KnowledgeSegment[],
): number {
  const childName = normalizeConceptName(child.name);
  const parentName = normalizeConceptName(parent.name);
  let score = 0;

  for (const segment of segments) {
    const normalizedText = segment.text
      .normalize("NFKC")
      .toLowerCase()
      .replaceAll(/[^\p{L}\p{N}]+/gu, " ");
    if (!normalizedText.includes(childName) || !normalizedText.includes(parentName)) {
      continue;
    }

    const childPosition = normalizedText.indexOf(childName);
    const parentPosition = normalizedText.indexOf(parentName);
    const childBeforeParent = childPosition < parentPosition;
    const between = childBeforeParent
      ? normalizedText.slice(childPosition + childName.length, parentPosition)
      : normalizedText.slice(parentPosition + parentName.length, childPosition);

    if (childBeforeParent && /\b(?:is|are|kind|strategy|type|part|within)\b/u.test(between)) {
      score = Math.max(score, 0.25);
    }

    if (
      !childBeforeParent &&
      /\b(?:include|includes|support|supports|contain|contains)\b/u.test(between)
    ) {
      score = Math.max(score, 0.2);
    }
  }

  return score;
}

export function rankHierarchyCandidates(
  concepts: readonly KnowledgeConcept[],
  rootConceptId: string | undefined,
  cooccurrence: ReadonlyMap<string, number>,
  segments: readonly KnowledgeSegment[],
): HierarchyCandidate[] {
  const rootConcept = concepts.find((concept) => concept.id === rootConceptId);
  const candidates: HierarchyCandidate[] = [];

  for (const child of concepts) {
    if (child.id === rootConceptId || evidenceCount(child) === 0) {
      continue;
    }

    const childSourceCount = Math.max(1, evidenceCount(child));
    const rankedParents = concepts
      .filter((parent) => {
        if (parent.id === child.id || parent.id === rootConceptId) {
          return false;
        }

        return evidenceCount(parent) > 0;
      })
      .map((parent) => {
        const sharedSegments = cooccurrence.get(conceptPairKey(child.id, parent.id)) ?? 0;
        const cooccurrenceScore = sharedSegments / childSourceCount;
        const generality = Math.min(1, evidenceCount(parent) / Math.max(1, evidenceCount(child)));
        const lexicalSignal = lexicalHierarchySignal(child, parent, segments);
        const confidence = roundScore(cooccurrenceScore * 0.5 + generality * 0.15 + lexicalSignal);

        return { parent, confidence, sharedSegments, lexicalSignal };
      })
      .filter((candidate) => candidate.confidence >= 0.5)
      .sort((left, right) => {
        const confidenceDifference = right.confidence - left.confidence;
        return confidenceDifference !== 0
          ? confidenceDifference
          : left.parent.normalizedName.localeCompare(right.parent.normalizedName);
      })
      .slice(0, 5);

    for (const ranked of rankedParents) {
      candidates.push({
        conceptId: child.id,
        parentConceptId: ranked.parent.id,
        confidence: ranked.confidence,
        sources: uniqueSources([...child.sources, ...ranked.parent.sources]),
        signals: [
          "cooccurrence-generality",
          `shared-segments:${ranked.sharedSegments}`,
          ...(ranked.lexicalSignal > 0 ? ["lexical-hierarchy-cue"] : []),
        ],
      });
    }

    if (rootConcept !== undefined) {
      candidates.push({
        conceptId: child.id,
        parentConceptId: rootConcept.id,
        confidence: rankedParents.length === 0 ? 0.55 : 0.45,
        sources: uniqueSources([...child.sources, ...rootConcept.sources]),
        signals: [
          rankedParents.length === 0 ? "metadata-root-fallback" : "metadata-root-alternative",
        ],
      });
    }
  }

  return candidates.sort((left, right) => {
    const conceptDifference = left.conceptId.localeCompare(right.conceptId);
    return conceptDifference !== 0
      ? conceptDifference
      : right.confidence - left.confidence ||
          left.parentConceptId.localeCompare(right.parentConceptId);
  });
}
