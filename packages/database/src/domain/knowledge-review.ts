import {
  assertSuggestionTransition,
  DomainInvariantError,
  type SuggestionStatus,
} from "./invariants.js";

export type ReviewableSuggestionType =
  | "NEW_CONCEPT"
  | "MERGE_CONCEPT"
  | "MOVE_CONCEPT"
  | "NEW_RELATIONSHIP"
  | "POSSIBLE_CONFLICT"
  | "RENAME_CONCEPT";

export type AcceptedReviewEffect =
  "ATTACH_CONCEPT" | "MERGE_CONCEPTS" | "MOVE_CONCEPT" | "CREATE_RELATIONSHIP";

export interface ReviewableSuggestion {
  type: ReviewableSuggestionType;
  status: SuggestionStatus;
  subjectConceptId: string | null;
  candidateConceptId: string | null;
  payload: Record<string, unknown>;
}

export interface KnowledgeReviewPlan {
  decision: Exclude<SuggestionStatus, "PENDING">;
  subjectConceptId: string | null;
  candidateConceptId: string | null;
  payload: Record<string, unknown>;
  corrected: boolean;
  effect?: AcceptedReviewEffect;
}

const ACCEPT_EFFECTS: Partial<Record<ReviewableSuggestionType, AcceptedReviewEffect>> = {
  NEW_CONCEPT: "ATTACH_CONCEPT",
  MERGE_CONCEPT: "MERGE_CONCEPTS",
  MOVE_CONCEPT: "MOVE_CONCEPT",
  NEW_RELATIONSHIP: "CREATE_RELATIONSHIP",
};

export function planKnowledgeReview(
  suggestion: ReviewableSuggestion,
  input: {
    decision: Exclude<SuggestionStatus, "PENDING">;
    candidateConceptId?: string;
    payload?: Record<string, unknown>;
  },
): KnowledgeReviewPlan {
  assertSuggestionTransition(suggestion.status, input.decision);
  const candidateConceptId = input.candidateConceptId ?? suggestion.candidateConceptId;
  const payload = input.payload ?? suggestion.payload;
  const corrected =
    candidateConceptId !== suggestion.candidateConceptId ||
    JSON.stringify(payload) !== JSON.stringify(suggestion.payload);

  if (input.decision !== "ACCEPTED") {
    return {
      decision: input.decision,
      subjectConceptId: suggestion.subjectConceptId,
      candidateConceptId,
      payload,
      corrected,
    };
  }

  if (suggestion.subjectConceptId === null) {
    throw new DomainInvariantError(
      "SUGGESTION_SUBJECT_REQUIRED",
      "An accepted knowledge suggestion requires a subject concept.",
    );
  }
  const effect = ACCEPT_EFFECTS[suggestion.type];
  if (effect === undefined) {
    throw new DomainInvariantError(
      "SUGGESTION_TYPE_UNSUPPORTED",
      `Suggestion type ${suggestion.type} cannot be accepted by this service.`,
    );
  }
  if (effect !== "ATTACH_CONCEPT" && candidateConceptId === null) {
    throw new DomainInvariantError(
      "SUGGESTION_CANDIDATE_REQUIRED",
      `${suggestion.type} requires a candidate concept.`,
    );
  }

  return {
    decision: input.decision,
    subjectConceptId: suggestion.subjectConceptId,
    candidateConceptId,
    payload,
    corrected,
    effect,
  };
}
