import type {
  KnowledgeConcept,
  KnowledgeEngineResult,
  KnowledgeSuggestionDraft,
} from "../types.js";
import type { ConceptComparison, ReasoningProvider, RelationshipClassification } from "./types.js";

export interface ReasoningEnhancementSummary {
  provider: ReasoningProvider["kind"];
  eligible: number;
  attempted: number;
  enhanced: number;
  unavailable: number;
}

export interface ReasoningEnhancementResult {
  suggestions: KnowledgeSuggestionDraft[];
  summary: ReasoningEnhancementSummary;
}

function reference(concept: KnowledgeConcept) {
  return { id: concept.id, name: concept.name, aliases: [...concept.aliases] };
}

function isAmbiguous(draft: KnowledgeSuggestionDraft, result: KnowledgeEngineResult): boolean {
  if (draft.recommendation !== "REVIEW") return false;
  if (draft.type === "MERGE_CONCEPT") {
    return draft.signals.includes("engine-recommendation:REVIEW");
  }
  if (draft.type === "NEW_RELATIONSHIP") return draft.confidence < 0.8;
  if (draft.type !== "MOVE_CONCEPT") return false;
  const alternatives = result.hierarchyCandidates
    .filter((candidate) => candidate.conceptId === draft.subjectConceptId)
    .toSorted(
      (left, right) =>
        right.confidence - left.confidence ||
        left.parentConceptId.localeCompare(right.parentConceptId),
    );
  const [first, second] = alternatives;
  return (
    draft.confidence < 0.75 ||
    (first !== undefined && second !== undefined && first.confidence - second.confidence <= 0.1)
  );
}

function appliedDraft(
  draft: KnowledgeSuggestionDraft,
  provider: ReasoningProvider,
  task: "COMPARE_CONCEPTS" | "CLASSIFY_RELATIONSHIP",
  decision: ConceptComparison | RelationshipClassification,
): KnowledgeSuggestionDraft {
  const verdict = "verdict" in decision ? decision.verdict : decision.type;
  return {
    ...draft,
    rationale: `${draft.rationale} Local reasoning: ${decision.rationale}`,
    signals: [
      ...draft.signals,
      `reasoning-provider:${provider.kind}`,
      `reasoning-result:${verdict}`,
    ],
    payload: {
      ...draft.payload,
      reasoning: {
        status: "APPLIED",
        provider: provider.kind,
        task,
        verdict,
        confidence: decision.confidence,
      },
    },
  };
}

function unavailableDraft(
  draft: KnowledgeSuggestionDraft,
  provider: ReasoningProvider,
): KnowledgeSuggestionDraft {
  return {
    ...draft,
    signals: [...draft.signals, `reasoning-provider:${provider.kind}`, "reasoning-unavailable"],
    payload: {
      ...draft.payload,
      reasoning: { status: "UNAVAILABLE", provider: provider.kind },
    },
  };
}

export async function enhanceAmbiguousSuggestions(
  result: KnowledgeEngineResult,
  suggestions: readonly KnowledgeSuggestionDraft[],
  provider: ReasoningProvider,
  maximumCases = 8,
): Promise<ReasoningEnhancementResult> {
  if (!Number.isInteger(maximumCases) || maximumCases < 0 || maximumCases > 25) {
    throw new Error("maximumCases must be an integer between 0 and 25.");
  }
  const eligibleIds = new Set(
    suggestions.filter((draft) => isAmbiguous(draft, result)).map((draft) => draft.id),
  );
  const selectedIds = new Set([...eligibleIds].slice(0, maximumCases));
  const concepts = new Map(result.concepts.map((concept) => [concept.id, concept]));
  let attempted = 0;
  let enhanced = 0;
  let unavailable = 0;
  const output: KnowledgeSuggestionDraft[] = [];

  for (const draft of suggestions) {
    if (provider.kind === "disabled" || !selectedIds.has(draft.id)) {
      output.push({ ...draft });
      continue;
    }
    const source = concepts.get(draft.subjectConceptId);
    const target =
      draft.candidateConceptId === undefined ? undefined : concepts.get(draft.candidateConceptId);
    if (source === undefined || target === undefined) {
      output.push({ ...draft });
      continue;
    }
    attempted += 1;
    try {
      if (draft.type === "MERGE_CONCEPT") {
        const decision = await provider.compareConcepts({
          left: reference(source),
          right: reference(target),
          similarityScore: draft.confidence,
          signals: [...draft.signals],
        });
        if (decision === undefined) {
          output.push({ ...draft });
        } else {
          enhanced += 1;
          output.push(appliedDraft(draft, provider, "COMPARE_CONCEPTS", decision));
        }
      } else {
        const decision = await provider.classifyRelationship({
          source: reference(source),
          target: reference(target),
          expectedType: draft.type === "MOVE_CONCEPT" ? "PART_OF" : "RELATED_TO",
          deterministicConfidence: draft.confidence,
          signals: [...draft.signals],
        });
        if (decision === undefined) {
          output.push({ ...draft });
        } else {
          enhanced += 1;
          output.push(appliedDraft(draft, provider, "CLASSIFY_RELATIONSHIP", decision));
        }
      }
    } catch {
      unavailable += 1;
      output.push(unavailableDraft(draft, provider));
    }
  }

  return {
    suggestions: output,
    summary: {
      provider: provider.kind,
      eligible: eligibleIds.size,
      attempted,
      enhanced,
      unavailable,
    },
  };
}
