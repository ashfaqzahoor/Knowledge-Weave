import { beforeAll, describe, expect, it } from "vitest";

import {
  importFixtureCollection,
  type NormalizedConversation,
} from "@conversation-knowledge/importers";

import fixtureData from "../../../../test-data/conversations/technical-foundations.json";
import {
  cosineSimilarity,
  embedText,
  LOCAL_EMBEDDING_DIMENSIONS,
} from "../embeddings/local-embedding.js";
import { evaluateRetrieval } from "../evaluation/evaluate-retrieval.js";
import { runKnowledgeEngine } from "../pipeline/run-engine.js";
import { normalizeConceptName } from "../text/terms.js";
import type {
  KnowledgeConcept,
  KnowledgeEngineResult,
  RetrievalEvaluationCases,
} from "../types.js";
import {
  createKnowledgeRetrievalIndex,
  type KnowledgeRetrievalIndex,
} from "./knowledge-retrieval-index.js";

let conversations: readonly NormalizedConversation[];
let result: KnowledgeEngineResult;
let index: KnowledgeRetrievalIndex;

function findConcept(name: string): KnowledgeConcept {
  const normalized = normalizeConceptName(name);
  const concept = result.concepts.find((candidate) =>
    [candidate.name, ...candidate.aliases].map(normalizeConceptName).includes(normalized),
  );
  if (concept === undefined) {
    throw new Error(`Expected concept not found: ${name}.`);
  }
  return concept;
}

beforeAll(async () => {
  conversations = await importFixtureCollection(fixtureData);
  result = runKnowledgeEngine(conversations);
  index = createKnowledgeRetrievalIndex(result, conversations);
});

describe("local embeddings", () => {
  it("is deterministic, finite, normalized, and fixed-width", () => {
    const first = embedText("signed tokens and identity claims");
    const second = embedText("signed tokens and identity claims");
    const magnitude = Math.sqrt(first.vector.reduce((sum, value) => sum + value * value, 0));

    expect(first).toEqual(second);
    expect(first.vector).toHaveLength(LOCAL_EMBEDDING_DIMENSIONS);
    expect(first.vector.every(Number.isFinite)).toBe(true);
    expect(magnitude).toBeCloseTo(1, 10);
    expect(cosineSimilarity(first.vector, second.vector)).toBeCloseTo(1, 10);
  });

  it("rejects comparisons with incompatible dimensions", () => {
    expect(() => cosineSimilarity([1], [1, 0])).toThrow(/dimensions differ/u);
  });
});

describe("knowledge retrieval", () => {
  it("stores a local embedding for every concept and message", () => {
    expect(index.conceptEmbeddings).toHaveLength(result.concepts.length);
    expect(index.messageEmbeddings).toHaveLength(
      conversations.reduce((count, conversation) => count + conversation.messages.length, 0),
    );
    expect(index.conceptEmbeddings.every((record) => record.embedding.vector.length === 384)).toBe(
      true,
    );
  });

  it("retrieves duplicate concepts by observed aliases", () => {
    const jwt = findConcept("JWT");
    const matches = index.duplicateCandidates("JSON Web Token", 3);

    expect(matches[0]?.concept.id).toBe(jwt.id);
    expect(matches[0]?.signals).toContain("normalized-name-match");
  });

  it("retrieves semantic messages with source coordinates", () => {
    const matches = index.searchMessages("signed token payload and signature", 5);

    expect(
      matches.some((match) => match.message.conversationExternalId === "chatgpt-jwt-intro"),
    ).toBe(true);
    expect(matches.every((match) => match.message.messageIndex >= 0)).toBe(true);
    expect(matches.every((match) => match.message.contentHash.length === 64)).toBe(true);
  });

  it("meets the fixture retrieval quality floor", () => {
    const jwt = findConcept("JWT");
    const refreshToken = findConcept("Refresh Token");
    const ttl = findConcept("TTL");
    const redis = findConcept("Redis");
    const cases: RetrievalEvaluationCases = {
      relatedConcepts: [{ queryConceptId: jwt.id, expectedConceptId: refreshToken.id, topK: 5 }],
      duplicates: [{ query: "JSON Web Token", expectedConceptId: jwt.id, topK: 3 }],
      parents: [{ queryConceptId: ttl.id, expectedParentConceptId: redis.id, topK: 5 }],
      messages: [
        {
          query: "signed token payload and signature",
          expectedConversationExternalId: "chatgpt-jwt-intro",
          topK: 5,
        },
      ],
    };
    const metrics = evaluateRetrieval(index, cases);

    expect(metrics.conceptRecallAtK).toBe(1);
    expect(metrics.duplicateRecallAtK).toBe(1);
    expect(metrics.parentRecallAtK).toBe(1);
    expect(metrics.messageRecallAtK).toBe(1);
    expect(metrics.meanReciprocalRank).toBeGreaterThanOrEqual(0.45);
  });

  it("derives retrieval from a novel domain without configured vocabulary", async () => {
    const novelConversations = await importFixtureCollection({
      schemaVersion: 1,
      workspace: "novel-retrieval",
      knowledgeSpace: "Woodworking Notes",
      conversations: [
        {
          id: "joinery-1",
          provider: "OTHER",
          title: "Dovetail Joinery",
          tags: [],
          messages: [
            { index: 0, role: "user", content: "How do dovetail joints connect drawers?" },
            {
              index: 1,
              role: "assistant",
              content: "Interlocking dovetail pins and tails create a strong drawer joint.",
            },
          ],
        },
      ],
    });
    const novelResult = runKnowledgeEngine(novelConversations);
    const novelIndex = createKnowledgeRetrievalIndex(novelResult, novelConversations);

    expect(
      novelIndex.searchMessages("interlocking drawer joint", 1)[0]?.message.conversationExternalId,
    ).toBe("joinery-1");
    expect(novelIndex.duplicateCandidates("Dovetail Joinery", 1)[0]?.concept.name).toBe(
      "Dovetail Joinery",
    );
  });
});
