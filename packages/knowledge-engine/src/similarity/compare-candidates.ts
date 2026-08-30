import { acronymFor, jaccard, roundScore, termSet } from "../text/terms.js";
import type { ConceptCandidate, SimilarityRecord } from "../types.js";

function isAcronymMatch(left: ConceptCandidate, right: ConceptCandidate): boolean {
  const leftNames = [left.name, ...left.aliases];
  const rightNames = [right.name, ...right.aliases];

  return leftNames.some((leftName) =>
    rightNames.some((rightName) => {
      const leftAcronym = acronymFor(leftName);
      const rightAcronym = acronymFor(rightName);
      return (
        (leftAcronym !== undefined && leftAcronym === rightName.toUpperCase()) ||
        (rightAcronym !== undefined && rightAcronym === leftName.toUpperCase())
      );
    }),
  );
}

export function compareConceptCandidates(
  candidates: readonly ConceptCandidate[],
): SimilarityRecord[] {
  const similarities: SimilarityRecord[] = [];

  for (const [leftIndex, left] of candidates.entries()) {
    for (const right of candidates.slice(leftIndex + 1)) {
      const signals: string[] = [];
      const lexicalSimilarity = jaccard(
        termSet(left.normalizedName),
        termSet(right.normalizedName),
      );
      let score = lexicalSimilarity;

      if (isAcronymMatch(left, right)) {
        score = 0.99;
        signals.push("observed-acronym-expansion");
      } else if (lexicalSimilarity >= 0.8) {
        score = Math.max(score, 0.94);
        signals.push("near-identical-name-tokens");
      } else if (lexicalSimilarity >= 0.5) {
        score = Math.max(score, 0.68);
        signals.push("overlapping-name-tokens");
      }

      if (score >= 0.5) {
        similarities.push({
          leftCandidateId: left.id,
          rightCandidateId: right.id,
          score: roundScore(score),
          signals,
        });
      }
    }
  }

  return similarities.sort((left, right) => {
    const scoreDifference = right.score - left.score;
    if (scoreDifference !== 0) {
      return scoreDifference;
    }

    return `${left.leftCandidateId}:${left.rightCandidateId}`.localeCompare(
      `${right.leftCandidateId}:${right.rightCandidateId}`,
    );
  });
}
