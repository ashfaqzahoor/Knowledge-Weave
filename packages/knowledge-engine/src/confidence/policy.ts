import { roundScore } from "../text/terms.js";
import type {
  ConfidencePolicy,
  ConfidenceRecommendation,
  KnowledgeSuggestionType,
} from "../types.js";

export const DEFAULT_CONFIDENCE_POLICY: ConfidencePolicy = Object.freeze({
  autoAcceptMinimum: 0.9,
  reviewMinimum: 0.65,
  autoAcceptTypes: Object.freeze(["NEW_CONCEPT"] as const),
});

export function validateConfidencePolicy(policy: ConfidencePolicy): void {
  if (
    !Number.isFinite(policy.autoAcceptMinimum) ||
    !Number.isFinite(policy.reviewMinimum) ||
    policy.reviewMinimum < 0 ||
    policy.autoAcceptMinimum > 1 ||
    policy.reviewMinimum >= policy.autoAcceptMinimum
  ) {
    throw new Error("Confidence policy requires 0 <= reviewMinimum < autoAcceptMinimum <= 1.");
  }
}

export function recommendConfidenceAction(
  type: KnowledgeSuggestionType,
  confidence: number,
  policy: ConfidencePolicy = DEFAULT_CONFIDENCE_POLICY,
): ConfidenceRecommendation {
  validateConfidencePolicy(policy);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new Error("Suggestion confidence must be a finite number from 0 to 1.");
  }
  const boundedConfidence = roundScore(confidence);

  if (boundedConfidence >= policy.autoAcceptMinimum && policy.autoAcceptTypes.includes(type)) {
    return "AUTO_ACCEPT";
  }
  return boundedConfidence >= policy.reviewMinimum ? "REVIEW" : "IGNORE";
}
