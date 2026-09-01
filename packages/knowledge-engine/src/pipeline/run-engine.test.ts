import { beforeAll, describe, expect, it } from "vitest";

import { importFixtureCollection } from "@conversation-knowledge/importers";

import fixtureData from "../../../../test-data/conversations/technical-foundations.json";
import goldenData from "../../../../test-data/expected-knowledge/backend-engineering.json";
import { evaluateKnowledgeResult } from "../evaluation/evaluate.js";
import { normalizeConceptName } from "../text/terms.js";
import type { GoldenKnowledgeFixture, KnowledgeConcept, KnowledgeEngineResult } from "../types.js";
import { runKnowledgeEngine } from "./run-engine.js";

let result: KnowledgeEngineResult;

function findConcept(
  engineResult: KnowledgeEngineResult,
  name: string,
): KnowledgeConcept | undefined {
  const normalized = normalizeConceptName(name);
  return engineResult.concepts.find((concept) =>
    [concept.name, ...concept.aliases].map(normalizeConceptName).includes(normalized),
  );
}

beforeAll(async () => {
  result = runKnowledgeEngine(await importFixtureCollection(fixtureData));
});

describe("deterministic knowledge engine V0", () => {
  it("returns identical output for identical normalized input", async () => {
    const second = runKnowledgeEngine(await importFixtureCollection(fixtureData));
    expect(second).toEqual(result);
  });

  it("segments real topic drift while preserving short-answer context", () => {
    const drift = result.segments.filter(
      (segment) => segment.conversationExternalId === "claude-topic-drift",
    );
    const multipleTopics = result.segments.filter(
      (segment) => segment.conversationExternalId === "chatgpt-multiple-topics",
    );
    const shortAnswer = result.segments.filter(
      (segment) => segment.conversationExternalId === "chatgpt-short-answer-context",
    );

    expect(drift.map((segment) => [segment.messageStart, segment.messageEnd])).toEqual([
      [0, 1],
      [2, 3],
    ]);
    expect(multipleTopics.map((segment) => [segment.messageStart, segment.messageEnd])).toEqual([
      [0, 1],
      [2, 3],
    ]);
    expect(shortAnswer.map((segment) => [segment.messageStart, segment.messageEnd])).toEqual([
      [0, 2],
    ]);
  });

  it("consolidates observed acronym expansions without merging related concepts", () => {
    const tokenConcept = findConcept(result, "JWT");
    const oauth = findConcept(result, "OAuth");
    const openIdConnect = findConcept(result, "OpenID Connect");

    expect(tokenConcept?.aliases.map(normalizeConceptName)).toContain(
      normalizeConceptName("JSON Web Tokens"),
    );
    expect(
      result.duplicateCandidates.some(
        (candidate) => candidate.recommendation === "MERGE" && candidate.confidence >= 0.94,
      ),
    ).toBe(true);
    expect(oauth?.id).toBeDefined();
    expect(openIdConnect?.id).toBeDefined();
    expect(oauth?.id).not.toBe(openIdConnect?.id);
  });

  it.each(["Authentication", "JWT", "Redis"])(
    "consolidates %s evidence across providers",
    (name) => {
      const concept = findConcept(result, name);
      const providers = new Set(concept?.sources.map((source) => source.provider));

      expect(concept).toBeDefined();
      expect(providers.size).toBeGreaterThanOrEqual(2);
    },
  );

  it("keeps every generated concept and relationship traceable", () => {
    for (const concept of result.concepts) {
      expect(concept.sources.length, concept.name).toBeGreaterThan(0);

      for (const source of concept.sources) {
        expect(source.conversationExternalId.length).toBeGreaterThan(0);
        expect(source.extractorVersion).toBe("deterministic-v0");

        if (source.origin === "messages") {
          expect(source.messageStart).toBeGreaterThanOrEqual(0);
          expect(source.messageEnd).toBeGreaterThanOrEqual(source.messageStart ?? 0);
          expect(source.messageHashes).toHaveLength(
            (source.messageEnd ?? 0) - (source.messageStart ?? 0) + 1,
          );
        }
      }
    }

    for (const relationship of result.relationships) {
      expect(relationship.sources.length).toBeGreaterThan(0);
    }
  });

  it("meets the checked-in golden quality floor", () => {
    const metrics = evaluateKnowledgeResult(result, goldenData as GoldenKnowledgeFixture);

    expect(metrics.conceptPrecision).toBeGreaterThanOrEqual(0.3);
    expect(metrics.conceptRecall).toBeGreaterThanOrEqual(0.9);
    expect(metrics.duplicateMergeRecall).toBe(1);
    expect(metrics.falseMergeRate).toBe(0);
    expect(metrics.relationshipRecall).toBeGreaterThanOrEqual(0.4);
    expect(metrics.sourceTraceabilityCompleteness).toBe(1);
  });

  it("extracts source-backed claims and flags only the fixture's potential contradiction", () => {
    const conflict = result.conflictCandidates[0];
    const claims = new Map(result.claims.map((claim) => [claim.id, claim]));

    expect(result.claims.length).toBeGreaterThan(0);
    expect(result.claims.every((claim) => claim.source.origin === "messages")).toBe(true);
    expect(result.conflictCandidates).toHaveLength(1);
    expect(claims.get(conflict?.leftClaimId ?? "")?.statement).toMatch(/JWTs must always/u);
    expect(claims.get(conflict?.rightClaimId ?? "")?.statement).toMatch(/JWTs must always/u);
    expect(conflict?.rationale).toContain("neither claim is treated as authoritative");
  });
});

describe("domain-independent extraction", () => {
  it("derives a novel knowledge space and concepts from source data", async () => {
    const novelFixture = {
      schemaVersion: 1,
      workspace: "novel-domain",
      knowledgeSpace: "Gardening Notes",
      conversations: [
        {
          id: "garden-1",
          provider: "OTHER",
          title: "Tomatoes and Drip Irrigation",
          tags: [],
          messages: [
            {
              index: 0,
              role: "user",
              content: "How does drip irrigation help tomatoes?",
            },
            {
              index: 1,
              role: "assistant",
              content: "Drip irrigation delivers water near tomato roots with less evaporation.",
            },
          ],
        },
      ],
    } as const;
    const novelResult = runKnowledgeEngine(await importFixtureCollection(novelFixture));

    expect(findConcept(novelResult, "Gardening Notes")).toBeDefined();
    expect(findConcept(novelResult, "Tomatoes")).toBeDefined();
    expect(findConcept(novelResult, "Drip Irrigation")).toBeDefined();
    expect(novelResult.concepts.every((concept) => concept.sources.length > 0)).toBe(true);
  });
});
