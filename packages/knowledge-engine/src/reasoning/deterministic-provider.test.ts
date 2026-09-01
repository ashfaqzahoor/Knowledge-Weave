import { describe, expect, it } from "vitest";

import {
  DeterministicReasoningProvider,
  DisabledReasoningProvider,
} from "./deterministic-provider.js";

const concepts = {
  left: { id: "left", name: "JSON Web Token", aliases: [] },
  right: { id: "right", name: "JWT", aliases: [] },
};

describe("local deterministic reasoning providers", () => {
  it("keeps disabled mode inert", async () => {
    const provider = new DisabledReasoningProvider();
    await expect(
      provider.compareConcepts({
        ...concepts,
        similarityScore: 0.99,
        signals: ["observed-acronym-expansion"],
      }),
    ).resolves.toBeUndefined();
  });

  it("uses explainable signals without inventing a vocabulary", async () => {
    const provider = new DeterministicReasoningProvider();
    await expect(
      provider.compareConcepts({
        ...concepts,
        similarityScore: 0.99,
        signals: ["observed-acronym-expansion"],
      }),
    ).resolves.toMatchObject({ verdict: "SAME", confidence: 0.99 });
    await expect(
      provider.classifyRelationship({
        source: concepts.right,
        target: concepts.left,
        expectedType: "PART_OF",
        deterministicConfidence: 0.68,
        signals: ["lexical-hierarchy-cue"],
      }),
    ).resolves.toMatchObject({ type: "PART_OF", confidence: 0.68 });
  });
});
