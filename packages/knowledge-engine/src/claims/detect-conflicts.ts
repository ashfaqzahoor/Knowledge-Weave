import { jaccard, roundScore, termSet } from "../text/terms.js";
import { normalizeClaimStatement } from "./extract-claims.js";
import type {
  ClaimSimilarityRecord,
  ComparableClaim,
  PotentialConflictCandidate,
} from "../types.js";

const EXCLUSIVE_CUE = /\b(?:always|cannot|never|only)\b/iu;
const NEGATION_CUE = /\b(?:cannot|isn['’]t|mustn['’]t|never|no|not|shouldn['’]t|won['’]t)\b/iu;

function pair(leftId: string, rightId: string): [string, string] {
  return leftId.localeCompare(rightId) <= 0 ? [leftId, rightId] : [rightId, leftId];
}

export function compareClaims(claims: readonly ComparableClaim[]): ClaimSimilarityRecord[] {
  const records: ClaimSimilarityRecord[] = [];
  for (const [leftIndex, left] of claims.entries()) {
    for (const right of claims.slice(leftIndex + 1)) {
      if (left.normalizedStatement === right.normalizedStatement) continue;
      const statementSimilarity = jaccard(termSet(left.statement), termSet(right.statement));
      const conceptSimilarity = jaccard(termSet(left.conceptKey), termSet(right.conceptKey));
      const sameConcept = left.conceptKey === right.conceptKey;
      const score = roundScore(
        Math.max(statementSimilarity, conceptSimilarity, sameConcept ? 0.55 : 0),
      );
      if (score < 0.45) continue;
      const [leftClaimId, rightClaimId] = pair(left.id, right.id);
      records.push({
        leftClaimId,
        rightClaimId,
        score,
        signals: [
          ...(sameConcept ? ["same-concept"] : []),
          `statement-similarity:${roundScore(statementSimilarity)}`,
          `concept-similarity:${roundScore(conceptSimilarity)}`,
        ],
      });
    }
  }
  return records.sort(
    (left, right) =>
      right.score - left.score ||
      `${left.leftClaimId}:${left.rightClaimId}`.localeCompare(
        `${right.leftClaimId}:${right.rightClaimId}`,
      ),
  );
}

export function detectPotentialConflicts(
  claims: readonly ComparableClaim[],
): PotentialConflictCandidate[] {
  const byId = new Map(claims.map((claim) => [claim.id, claim]));
  const conflicts: PotentialConflictCandidate[] = [];
  for (const similarity of compareClaims(claims)) {
    const left = byId.get(similarity.leftClaimId);
    const right = byId.get(similarity.rightClaimId);
    if (left === undefined || right === undefined) continue;
    const leftNegative = NEGATION_CUE.test(left.statement);
    const rightNegative = NEGATION_CUE.test(right.statement);
    const statementSimilarity = jaccard(termSet(left.statement), termSet(right.statement));
    const oppositePolarity = leftNegative !== rightNegative && statementSimilarity >= 0.55;
    const absoluteAlternatives =
      left.conceptKey === right.conceptKey &&
      EXCLUSIVE_CUE.test(left.statement) &&
      EXCLUSIVE_CUE.test(right.statement) &&
      normalizeClaimStatement(left.statement) !== normalizeClaimStatement(right.statement);
    if (!oppositePolarity && !absoluteAlternatives) continue;
    const confidence = roundScore(
      Math.min(0.92, (oppositePolarity ? 0.66 : 0.62) + similarity.score * 0.2),
    );
    conflicts.push({
      leftClaimId: similarity.leftClaimId,
      rightClaimId: similarity.rightClaimId,
      confidence,
      rationale: oppositePolarity
        ? "These source-backed claims discuss similar knowledge with opposing polarity. Review their context; neither claim is treated as authoritative."
        : "These source-backed claims make different absolute statements about the same concept. Review their context; neither claim is treated as authoritative.",
      signals: [
        ...similarity.signals,
        oppositePolarity ? "opposing-polarity" : "competing-absolute-statements",
      ],
    });
  }
  return conflicts;
}
