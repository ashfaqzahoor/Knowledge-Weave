import { beforeAll, describe, expect, it } from "vitest";

import { importFixtureCollection } from "@conversation-knowledge/importers";

import fixtureData from "../../../../test-data/conversations/technical-foundations.json";
import {
  DEFAULT_CONFIDENCE_POLICY,
  recommendConfidenceAction,
  validateConfidencePolicy,
} from "../confidence/policy.js";
import { runKnowledgeEngine } from "../pipeline/run-engine.js";
import type { KnowledgeEngineResult } from "../types.js";
import { generateKnowledgeSuggestions } from "./generate-suggestions.js";

let result: KnowledgeEngineResult;

beforeAll(async () => {
  result = runKnowledgeEngine(await importFixtureCollection(fixtureData));
});

describe("central confidence policy", () => {
  it("auto-accepts only explicitly safe high-confidence types", () => {
    expect(recommendConfidenceAction("NEW_CONCEPT", 0.95)).toBe("AUTO_ACCEPT");
    expect(recommendConfidenceAction("MERGE_CONCEPT", 0.99)).toBe("REVIEW");
    expect(recommendConfidenceAction("MOVE_CONCEPT", 0.92)).toBe("REVIEW");
    expect(recommendConfidenceAction("NEW_RELATIONSHIP", 0.92)).toBe("REVIEW");
  });

  it("routes uncertain scores to review and weak scores to ignore", () => {
    expect(recommendConfidenceAction("NEW_CONCEPT", 0.65)).toBe("REVIEW");
    expect(recommendConfidenceAction("NEW_CONCEPT", 0.6499)).toBe("IGNORE");
  });

  it("rejects overlapping or out-of-range thresholds", () => {
    expect(() =>
      validateConfidencePolicy({
        autoAcceptMinimum: 0.6,
        reviewMinimum: 0.7,
        autoAcceptTypes: ["NEW_CONCEPT"],
      }),
    ).toThrow(/reviewMinimum/u);
    expect(() => recommendConfidenceAction("NEW_CONCEPT", Number.NaN)).toThrow(/finite number/u);
  });
});

describe("knowledge suggestion generation", () => {
  it("is deterministic and produces source-backed concept, move, and relationship suggestions", () => {
    const first = generateKnowledgeSuggestions(result);
    const second = generateKnowledgeSuggestions(result);
    const types = new Set(first.map((suggestion) => suggestion.type));

    expect(second).toEqual(first);
    expect(types).toContain("NEW_CONCEPT");
    expect(types).toContain("MOVE_CONCEPT");
    expect(types).toContain("NEW_RELATIONSHIP");
    expect(first.every((suggestion) => suggestion.sources.length > 0)).toBe(true);
    expect(
      first.every((suggestion) => suggestion.confidence >= 0 && suggestion.confidence <= 1),
    ).toBe(true);
    expect(first.every((suggestion) => suggestion.rationale.includes("Evidence:"))).toBe(true);
  });

  it("creates a review-only merge suggestion for ambiguous separate concepts", () => {
    const [left, right] = result.concepts.slice(0, 2);
    const [leftCandidate, rightCandidate] = result.conceptCandidates.slice(0, 2);
    if (
      left === undefined ||
      right === undefined ||
      leftCandidate === undefined ||
      rightCandidate === undefined
    ) {
      throw new Error("Fixture must contain at least two concepts and candidates.");
    }
    const synthetic: KnowledgeEngineResult = {
      ...result,
      concepts: [
        { ...left, candidateIds: [leftCandidate.id], sources: left.sources.slice(0, 1) },
        {
          ...right,
          candidateIds: [rightCandidate.id],
          sources: [...right.sources, ...left.sources],
        },
      ],
      conceptCandidates: [leftCandidate, rightCandidate],
      duplicateCandidates: [
        {
          leftCandidateId: leftCandidate.id,
          rightCandidateId: rightCandidate.id,
          confidence: 0.82,
          recommendation: "REVIEW",
          signals: ["ambiguous-similarity"],
        },
      ],
      relationships: [],
      hierarchyCandidates: [],
    };
    const merge = generateKnowledgeSuggestions(synthetic).find(
      (suggestion) => suggestion.type === "MERGE_CONCEPT",
    );

    expect(merge).toMatchObject({
      candidateConceptId: right.id,
      confidence: 0.82,
      recommendation: "REVIEW",
      subjectConceptId: left.id,
    });
    expect(merge?.sources.length).toBeGreaterThan(0);
  });

  it("applies a caller-supplied policy without scattered thresholds", () => {
    const suggestions = generateKnowledgeSuggestions(result, {
      ...DEFAULT_CONFIDENCE_POLICY,
      autoAcceptMinimum: 0.98,
      reviewMinimum: 0.5,
    });

    expect(suggestions.some((suggestion) => suggestion.recommendation === "REVIEW")).toBe(true);
    expect(
      suggestions
        .filter((suggestion) => suggestion.confidence < 0.5)
        .every((suggestion) => suggestion.recommendation === "IGNORE"),
    ).toBe(true);
  });

  it("derives suggestions from a novel domain without configured concepts", async () => {
    const conversations = await importFixtureCollection({
      schemaVersion: 1,
      workspace: "ceramics",
      knowledgeSpace: "Ceramics Studio",
      conversations: [
        {
          id: "kiln-1",
          provider: "OTHER",
          title: "Kiln Firing and Stoneware Glaze",
          tags: [],
          messages: [
            { index: 0, role: "user", content: "How does kiln firing affect stoneware glaze?" },
            {
              index: 1,
              role: "assistant",
              content: "A controlled firing schedule melts glaze and matures the stoneware body.",
            },
          ],
        },
      ],
    });
    const novel = generateKnowledgeSuggestions(runKnowledgeEngine(conversations));

    expect(
      novel.some(
        (suggestion) =>
          suggestion.type === "NEW_CONCEPT" && suggestion.payload.canonicalName === "Kiln Firing",
      ),
    ).toBe(true);
  });
});
