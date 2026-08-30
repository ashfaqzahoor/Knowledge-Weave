export type SuggestionStatus = "PENDING" | "ACCEPTED" | "REJECTED" | "IGNORED";

export class DomainInvariantError extends Error {
  public readonly code: string;

  public constructor(code: string, message: string) {
    super(message);
    this.name = "DomainInvariantError";
    this.code = code;
  }
}

export function normalizeEntityName(value: string): string {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}+#.]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (normalized.length === 0) {
    throw new DomainInvariantError("NAME_EMPTY", "A knowledge entity name cannot be blank.");
  }

  return normalized;
}

export function assertConfidence(confidence: number): void {
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new DomainInvariantError(
      "CONFIDENCE_OUT_OF_RANGE",
      "Confidence must be a finite number from 0 to 1.",
    );
  }
}

export function assertMessagePosition(position: number): void {
  if (!Number.isSafeInteger(position) || position < 0) {
    throw new DomainInvariantError(
      "MESSAGE_POSITION_INVALID",
      "Message position must be a non-negative integer.",
    );
  }
}

export function assertSourceRange(startPosition: number, endPosition: number): void {
  assertMessagePosition(startPosition);
  assertMessagePosition(endPosition);

  if (startPosition > endPosition) {
    throw new DomainInvariantError(
      "SOURCE_RANGE_INVALID",
      "A source must start at or before its end position.",
    );
  }
}

export function assertDistinctRelationship(sourceConceptId: string, targetConceptId: string): void {
  if (sourceConceptId === targetConceptId) {
    throw new DomainInvariantError(
      "RELATIONSHIP_SELF_REFERENCE",
      "A concept cannot have a relationship to itself.",
    );
  }
}

export function assertMergeTarget(sourceConceptId: string, targetConceptId: string): void {
  if (sourceConceptId === targetConceptId) {
    throw new DomainInvariantError("CONCEPT_MERGE_SELF", "A concept cannot be merged into itself.");
  }
}

export function assertSuggestionTransition(
  current: SuggestionStatus,
  next: SuggestionStatus,
): void {
  if (current !== "PENDING" || next === "PENDING") {
    throw new DomainInvariantError(
      "SUGGESTION_TRANSITION_INVALID",
      `Suggestion status cannot transition from ${current} to ${next}.`,
    );
  }
}
