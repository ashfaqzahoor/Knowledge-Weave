import { describe, expect, it, vi } from "vitest";

import type {
  KnowledgeConcept,
  KnowledgeEngineResult,
  KnowledgeSuggestionDraft,
} from "../types.js";
import { enhanceAmbiguousSuggestions } from "./enhance-ambiguous.js";
import type { ReasoningProvider } from "./types.js";

const left: KnowledgeConcept = {
  id: "left",
  name: "Access Tokens",
  normalizedName: "access tokens",
  aliases: [],
  sources: [],
  candidateIds: ["left-candidate"],
};
const right: KnowledgeConcept = {
  id: "right",
  name: "Signed Tokens",
  normalizedName: "signed tokens",
  aliases: [],
  sources: [],
  candidateIds: ["right-candidate"],
};
const baseDraft: KnowledgeSuggestionDraft = {
  id: "merge",
  type: "MERGE_CONCEPT",
  subjectConceptId: left.id,
  candidateConceptId: right.id,
  confidence: 0.78,
  recommendation: "REVIEW",
  rationale: "Review a possible duplicate concept.",
  signals: ["engine-recommendation:REVIEW"],
  sources: [],
  payload: {},
};
const result: KnowledgeEngineResult = {
  engineVersion: "test",
  segments: [],
  conceptCandidates: [],
  similarities: [],
  duplicateCandidates: [],
  concepts: [left, right],
  relationships: [],
  hierarchyCandidates: [],
  claims: [],
  claimSimilarities: [],
  conflictCandidates: [],
};

describe("enhanceAmbiguousSuggestions", () => {
  it("calls local reasoning only for ambiguous review cases and preserves human review", async () => {
    const compareConcepts = vi.fn(() =>
      Promise.resolve({
        verdict: "RELATED" as const,
        confidence: 0.84,
        rationale: "The evidence supports related but distinct concepts.",
      }),
    );
    const provider = {
      kind: "ollama" as const,
      compareConcepts,
      classifyRelationship: vi.fn(),
    } satisfies ReasoningProvider;
    const safeDraft: KnowledgeSuggestionDraft = {
      ...baseDraft,
      id: "new-concept",
      type: "NEW_CONCEPT",
      candidateConceptId: undefined,
      confidence: 0.95,
      recommendation: "AUTO_ACCEPT",
      signals: [],
    };

    const enhanced = await enhanceAmbiguousSuggestions(result, [baseDraft, safeDraft], provider, 8);

    expect(compareConcepts).toHaveBeenCalledTimes(1);
    expect(enhanced.summary).toEqual({
      provider: "ollama",
      eligible: 1,
      attempted: 1,
      enhanced: 1,
      unavailable: 0,
    });
    expect(enhanced.suggestions[0]).toMatchObject({
      recommendation: "REVIEW",
      confidence: 0.78,
      payload: {
        reasoning: {
          status: "APPLIED",
          provider: "ollama",
          verdict: "RELATED",
          confidence: 0.84,
        },
      },
    });
    expect(enhanced.suggestions[1]).toEqual(safeDraft);
  });

  it("fails open to the deterministic review when the optional provider is unavailable", async () => {
    const provider = {
      kind: "ollama" as const,
      compareConcepts: vi.fn(() => Promise.reject(new Error("offline"))),
      classifyRelationship: vi.fn(),
    } satisfies ReasoningProvider;

    const enhanced = await enhanceAmbiguousSuggestions(result, [baseDraft], provider, 1);

    expect(enhanced.summary.unavailable).toBe(1);
    expect(enhanced.suggestions[0]).toMatchObject({
      recommendation: "REVIEW",
      payload: { reasoning: { status: "UNAVAILABLE", provider: "ollama" } },
    });
  });
});
