import { describe, expect, it } from "vitest";

import { DomainInvariantError } from "./invariants.js";
import { planKnowledgeReview, type ReviewableSuggestion } from "./knowledge-review.js";

const relationshipSuggestion: ReviewableSuggestion = {
  type: "NEW_RELATIONSHIP",
  status: "PENDING",
  subjectConceptId: "concept-a",
  candidateConceptId: "concept-b",
  payload: { relationshipType: "RELATED_TO" },
};

function expectCode(action: () => unknown, code: string): void {
  try {
    action();
  } catch (error: unknown) {
    expect(error).toBeInstanceOf(DomainInvariantError);
    if (error instanceof DomainInvariantError) {
      expect(error.code).toBe(code);
    }
    return;
  }

  throw new Error(`Expected domain invariant ${code} to fail.`);
}

describe("knowledge review planning", () => {
  it.each([
    ["NEW_CONCEPT", "ATTACH_CONCEPT"],
    ["MERGE_CONCEPT", "MERGE_CONCEPTS"],
    ["MOVE_CONCEPT", "MOVE_CONCEPT"],
    ["NEW_RELATIONSHIP", "CREATE_RELATIONSHIP"],
  ] as const)("maps accepted %s suggestions to %s", (type, effect) => {
    const plan = planKnowledgeReview(
      {
        ...relationshipSuggestion,
        type,
        candidateConceptId: type === "NEW_CONCEPT" ? null : "concept-b",
      },
      { decision: "ACCEPTED" },
    );

    expect(plan.effect).toBe(effect);
  });

  it("records a changed candidate as a user correction", () => {
    const plan = planKnowledgeReview(relationshipSuggestion, {
      decision: "ACCEPTED",
      candidateConceptId: "concept-c",
      payload: { relationshipType: "PART_OF" },
    });

    expect(plan.corrected).toBe(true);
    expect(plan.candidateConceptId).toBe("concept-c");
    expect(plan.payload).toEqual({ relationshipType: "PART_OF" });
  });

  it.each(["REJECTED", "IGNORED"] as const)(
    "allows %s without requiring mutation targets",
    (decision) => {
      const plan = planKnowledgeReview(
        {
          ...relationshipSuggestion,
          subjectConceptId: null,
          candidateConceptId: null,
        },
        { decision },
      );

      expect(plan.decision).toBe(decision);
      expect(plan.effect).toBeUndefined();
    },
  );

  it("rejects repeated reviews", () => {
    expectCode(
      () =>
        planKnowledgeReview(
          { ...relationshipSuggestion, status: "ACCEPTED" },
          { decision: "REJECTED" },
        ),
      "SUGGESTION_TRANSITION_INVALID",
    );
  });

  it("requires subject and candidate concepts for accepted graph changes", () => {
    expectCode(
      () =>
        planKnowledgeReview(
          { ...relationshipSuggestion, subjectConceptId: null },
          { decision: "ACCEPTED" },
        ),
      "SUGGESTION_SUBJECT_REQUIRED",
    );
    expectCode(
      () =>
        planKnowledgeReview(
          { ...relationshipSuggestion, candidateConceptId: null },
          { decision: "ACCEPTED" },
        ),
      "SUGGESTION_CANDIDATE_REQUIRED",
    );
  });

  it("blocks unsupported conflict acceptance until a dedicated workflow exists", () => {
    expectCode(
      () =>
        planKnowledgeReview(
          { ...relationshipSuggestion, type: "POSSIBLE_CONFLICT" },
          { decision: "ACCEPTED" },
        ),
      "SUGGESTION_TYPE_UNSUPPORTED",
    );
  });
});
