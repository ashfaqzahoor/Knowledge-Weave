import { describe, expect, it } from "vitest";

import {
  assertConfidence,
  assertDistinctRelationship,
  assertMergeTarget,
  assertSourceRange,
  assertSuggestionTransition,
  DomainInvariantError,
  normalizeEntityName,
} from "./invariants.js";

function expectInvariant(action: () => void, code: string): void {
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

describe("domain invariants", () => {
  it("normalizes equivalent concept labels deterministically", () => {
    expect(normalizeEntityName("  JSON   Web Tokens  ")).toBe("json web tokens");
    expect(normalizeEntityName("C++ / .NET")).toBe("c++ .net");
  });

  it("rejects empty normalized names", () => {
    expectInvariant(() => normalizeEntityName(" --- "), "NAME_EMPTY");
  });

  it.each([-0.01, 1.01, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid confidence %s",
    (confidence) => {
      expectInvariant(() => assertConfidence(confidence), "CONFIDENCE_OUT_OF_RANGE");
    },
  );

  it("accepts inclusive confidence boundaries", () => {
    expect(() => assertConfidence(0)).not.toThrow();
    expect(() => assertConfidence(1)).not.toThrow();
  });

  it("preserves valid source ranges and rejects reversed ranges", () => {
    expect(() => assertSourceRange(0, 12)).not.toThrow();
    expectInvariant(() => assertSourceRange(12, 3), "SOURCE_RANGE_INVALID");
  });

  it("rejects self-referencing relationships and merges", () => {
    expectInvariant(
      () => assertDistinctRelationship("concept-a", "concept-a"),
      "RELATIONSHIP_SELF_REFERENCE",
    );
    expectInvariant(() => assertMergeTarget("concept-a", "concept-a"), "CONCEPT_MERGE_SELF");
  });

  it("allows one terminal review decision only", () => {
    expect(() => assertSuggestionTransition("PENDING", "ACCEPTED")).not.toThrow();
    expectInvariant(
      () => assertSuggestionTransition("ACCEPTED", "REJECTED"),
      "SUGGESTION_TRANSITION_INVALID",
    );
    expectInvariant(
      () => assertSuggestionTransition("PENDING", "PENDING"),
      "SUGGESTION_TRANSITION_INVALID",
    );
  });
});
