import { describe, expect, it } from "vitest";

import {
  synthesizeKnowledgeAnswer,
  type RetrievedConceptCandidate,
  type RetrievedMessageCandidate,
} from "./synthesize-answer.js";
import { DeterministicReasoningProvider } from "../reasoning/deterministic-provider.js";
import type { ReasoningProvider } from "../reasoning/types.js";

describe("synthesizeKnowledgeAnswer", () => {
  const mockConcepts: RetrievedConceptCandidate[] = [
    {
      id: "concept-1",
      canonicalName: "JWT",
      description: "JSON Web Token authentication standard.",
      confidence: 0.95,
      sourceCount: 2,
    },
    {
      id: "concept-2",
      canonicalName: "OAuth",
      description: "Delegated authorization framework.",
      confidence: 0.92,
      sourceCount: 1,
    },
  ];

  const mockMessages: RetrievedMessageCandidate[] = [
    {
      id: "msg-1",
      conversationId: "conv-1",
      conversationTitle: "Auth Discussion",
      provider: "CHATGPT",
      position: 3,
      content: "JWT should be verified using cryptographic signatures to prevent tampering.",
      sourceUrl: "https://chatgpt.com/share/1",
    },
    {
      id: "msg-2",
      conversationId: "conv-2",
      conversationTitle: "OAuth Deep Dive",
      provider: "CLAUDE",
      position: 8,
      content: "OAuth 2.0 uses access tokens and refresh tokens for delegated access.",
      sourceUrl: null,
    },
  ];

  it("generates deterministic answer when no reasoning provider is passed", async () => {
    const result = await synthesizeKnowledgeAnswer({
      question: "What do I know about authentication?",
      concepts: mockConcepts,
      messages: mockMessages,
    });

    expect(result.mode).toBe("deterministic");
    expect(result.question).toBe("What do I know about authentication?");
    expect(result.answer).toContain("JWT");
    expect(result.answer).toContain("OAuth");
    expect(result.coveredConcepts).toHaveLength(2);
    expect(result.sources).toHaveLength(2);
    expect(result.sources[0]?.conversationTitle).toBe("Auth Discussion");
    expect(result.sources[0]?.provider).toBe("CHATGPT");
    expect(result.sources[0]?.position).toBe(3);
    expect(result.evidenceQuotes.length).toBeGreaterThan(0);
    expect(result.gaps.some((g) => g.topic.includes("OAuth"))).toBe(true);
  });

  it("reports when no concepts or messages match the query", async () => {
    const result = await synthesizeKnowledgeAnswer({
      question: "What is quantum computing?",
      concepts: [],
      messages: [],
    });

    expect(result.mode).toBe("deterministic");
    expect(result.answer).toContain(
      'No concepts or source messages were found in your knowledge base matching "What is quantum computing?"',
    );
    expect(result.coveredConcepts).toHaveLength(0);
    expect(result.sources).toHaveLength(0);
    expect(result.gaps).toHaveLength(0);
  });

  it("falls back to deterministic if reasoning provider fails", async () => {
    const failingProvider: ReasoningProvider = {
      kind: "ollama",
      compareConcepts: () => Promise.resolve(undefined),
      classifyRelationship: () => Promise.resolve(undefined),
      answerQuestion: () => Promise.reject(new Error("Connection refused")),
    };

    const result = await synthesizeKnowledgeAnswer({
      question: "What do I know about authentication?",
      concepts: mockConcepts,
      messages: mockMessages,
      reasoningProvider: failingProvider,
    });

    expect(result.mode).toBe("deterministic");
    expect(result.answer).toContain("JWT");
  });

  it("uses reasoning provider answer when available", async () => {
    const mockProvider: ReasoningProvider = {
      kind: "ollama",
      compareConcepts: () => Promise.resolve(undefined),
      classifyRelationship: () => Promise.resolve(undefined),
      answerQuestion: () =>
        Promise.resolve({
          answer: "You discussed JWT and OAuth across multiple AI chats.",
          coveredConceptNames: ["JWT", "OAuth"],
          inferredGaps: [
            {
              topic: "MFA",
              explanation: "Multi-factor authentication was not discussed in your notes.",
            },
          ],
        }),
    };

    const result = await synthesizeKnowledgeAnswer({
      question: "What do I know about authentication?",
      concepts: mockConcepts,
      messages: mockMessages,
      reasoningProvider: mockProvider,
    });

    expect(result.mode).toBe("reasoning");
    expect(result.answer).toBe("You discussed JWT and OAuth across multiple AI chats.");
    expect(result.gaps.some((g) => g.topic === "MFA")).toBe(true);
  });

  it("works with DeterministicReasoningProvider", async () => {
    const deterministicProvider = new DeterministicReasoningProvider();
    const result = await synthesizeKnowledgeAnswer({
      question: "Explain JWT",
      concepts: [mockConcepts[0]!],
      messages: [mockMessages[0]!],
      reasoningProvider: deterministicProvider,
    });

    expect(result.mode).toBe("reasoning");
    expect(result.answer).toContain("JWT");
    expect(result.coveredConcepts[0]?.name).toBe("JWT");
  });
});
