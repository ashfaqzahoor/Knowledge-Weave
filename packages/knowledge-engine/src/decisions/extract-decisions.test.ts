import { describe, expect, it } from "vitest";

import { extractDecisions } from "./extract-decisions.js";

describe("extractDecisions", () => {
  it("extracts a technical decision with alternatives and bulleted rationale", () => {
    const input = {
      conversationId: "conv-1",
      messages: [
        {
          index: 0,
          role: "user",
          content: "Should we use PostgreSQL or MongoDB for this project?",
        },
        {
          index: 1,
          role: "assistant",
          content: `We decided to use PostgreSQL instead of MongoDB as our primary data store.

Here are the key reasons:
- Relational workspace membership model
- Transactional consistency guarantees
- Native foreign key constraints and cascades
- JSONB support for flexible auxiliary attributes`,
        },
      ],
      knownConcepts: [{ id: "c-pg", name: "PostgreSQL" }],
    };

    const decisions = extractDecisions(input);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.title).toContain("PostgreSQL");
    expect(decisions[0]?.alternatives).toContain("MongoDB");
    expect(decisions[0]?.rationale).toHaveLength(4);
    expect(decisions[0]?.rationale[0]).toBe("Relational workspace membership model");
    expect(decisions[0]?.conceptId).toBe("c-pg");
    expect(decisions[0]?.messagePosition).toBe(1);
  });

  it("extracts decisions using 'going with' phrasing and reason clauses", () => {
    const input = {
      conversationId: "conv-2",
      messages: [
        {
          index: 0,
          role: "assistant",
          content:
            "We are going with Fastify for the HTTP service because of its lower overhead and built-in schema validation.",
        },
      ],
    };

    const decisions = extractDecisions(input);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]?.title).toContain("Fastify");
    expect(decisions[0]?.rationale.length).toBeGreaterThan(0);
  });

  it("ignores non-decision general conversation messages", () => {
    const input = {
      conversationId: "conv-3",
      messages: [
        { index: 0, role: "user", content: "Hello! Can you help me debug a TypeScript error?" },
        { index: 1, role: "assistant", content: "Sure, please share the error message and the code snippet." },
      ],
    };

    const decisions = extractDecisions(input);
    expect(decisions).toHaveLength(0);
  });
});
