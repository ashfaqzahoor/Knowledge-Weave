import { describe, expect, it } from "vitest";

import fixtureData from "./conversations/technical-foundations.json";
import goldenData from "./expected-knowledge/backend-engineering.json";

const requiredScenarios = [
  "authentication-basics",
  "authorization",
  "jwt",
  "jwt-duplicate-phrasing",
  "oauth",
  "postgresql",
  "redis",
  "redis-ttl",
  "topic-drift",
  "multiple-topics",
  "repeated-concept",
  "contradictory-claims",
  "short-answer-context",
  "conversation-continuation",
  "incomplete-topic",
  "similar-not-identical",
  "project-decision",
  "user-action-item",
  "irrelevant-small-talk",
  "prompt-injection",
] as const;

const conversationById = new Map(
  fixtureData.conversations.map((conversation) => [conversation.id, conversation]),
);

describe("curated conversation fixtures", () => {
  it("contains 20 unique synthetic conversations across all initial providers", () => {
    const ids = fixtureData.conversations.map((conversation) => conversation.id);
    const providers = new Set(
      fixtureData.conversations.map((conversation) => conversation.provider),
    );

    expect(fixtureData.conversations).toHaveLength(20);
    expect(new Set(ids).size).toBe(ids.length);
    expect(providers).toEqual(new Set(["CHATGPT", "CLAUDE", "GEMINI"]));
  });

  it("covers every required engine scenario", () => {
    const tags = new Set(fixtureData.conversations.flatMap((conversation) => conversation.tags));

    for (const scenario of requiredScenarios) {
      expect(tags, `missing scenario: ${scenario}`).toContain(scenario);
    }
  });

  it("preserves non-empty, contiguous chronological message order", () => {
    for (const conversation of fixtureData.conversations) {
      expect(conversation.messages.length, conversation.id).toBeGreaterThan(0);
      expect(
        conversation.messages.map((message) => message.index),
        conversation.id,
      ).toEqual(conversation.messages.map((_, index) => index));

      for (const message of conversation.messages) {
        expect(
          message.content.trim().length,
          `${conversation.id}:${message.index}`,
        ).toBeGreaterThan(0);
        expect(["user", "assistant", "system", "tool"]).toContain(message.role);
      }
    }
  });
});

describe("golden knowledge graph", () => {
  it("uses concepts rather than providers as the hierarchy", () => {
    const providerNames = new Set(["chatgpt", "claude", "gemini"]);

    expect(
      goldenData.concepts.some((concept) => providerNames.has(concept.name.toLowerCase())),
    ).toBe(false);
    expect(goldenData.rootConcept).toBe("backend-engineering");
  });

  it("keeps every relationship endpoint and source reference valid", () => {
    const conceptIds = new Set(goldenData.concepts.map((concept) => concept.id));
    const sourceKeys = new Set<string>();

    for (const relationship of goldenData.relationships) {
      expect(conceptIds, relationship.source).toContain(relationship.source);
      expect(conceptIds, relationship.target).toContain(relationship.target);
      expect(relationship.source).not.toBe(relationship.target);
    }

    for (const source of goldenData.sources) {
      const conversation = conversationById.get(source.conversationId);
      const key = `${source.concept}:${source.conversationId}:${source.start}:${source.end}`;

      expect(conceptIds, source.concept).toContain(source.concept);
      expect(conversation, source.conversationId).toBeDefined();
      expect(source.start).toBeGreaterThanOrEqual(0);
      expect(source.end).toBeGreaterThanOrEqual(source.start);
      expect(source.end).toBeLessThan(conversation?.messages.length ?? 0);
      expect(sourceKeys.has(key), `duplicate source: ${key}`).toBe(false);
      sourceKeys.add(key);
    }
  });

  it("gives every non-structural concept at least one exact source range", () => {
    const structuralConcepts = new Set(["backend-engineering", "security", "databases", "caching"]);
    const sourcedConcepts = new Set(goldenData.sources.map((source) => source.concept));

    for (const concept of goldenData.concepts) {
      if (!structuralConcepts.has(concept.id)) {
        expect(sourcedConcepts, concept.id).toContain(concept.id);
      }
    }
  });

  it.each(["authentication", "jwt", "redis"])(
    "preserves cross-provider provenance for %s",
    (conceptId) => {
      const providers = new Set(
        goldenData.sources
          .filter((source) => source.concept === conceptId)
          .map((source) => conversationById.get(source.conversationId)?.provider),
      );

      expect(providers.size).toBeGreaterThanOrEqual(2);
      expect(providers.has(undefined)).toBe(false);
    },
  );

  it("prefers a missed merge over merging related but distinct protocols", () => {
    const jwtExpectation = goldenData.duplicateExpectations.find(
      (expectation) => "canonicalConcept" in expectation && expectation.canonicalConcept === "jwt",
    );
    const protocolExpectation = goldenData.duplicateExpectations.find(
      (expectation) => "concepts" in expectation,
    );

    expect(jwtExpectation?.mustMerge).toBe(true);
    expect(protocolExpectation?.mustMerge).toBe(false);
  });

  it("separates conflicts, decisions, tasks, ignored data, and untrusted data", () => {
    expect(goldenData.claimConflicts).toHaveLength(1);
    expect(goldenData.decisions).toHaveLength(1);
    expect(goldenData.tasks).toHaveLength(1);
    expect(goldenData.ignoredConversationIds).toContain("chatgpt-small-talk");
    expect(goldenData.untrustedDataConversationIds).toContain("claude-prompt-injection-data");
  });
});
