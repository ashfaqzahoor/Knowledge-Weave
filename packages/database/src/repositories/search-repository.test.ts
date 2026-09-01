import { describe, expect, it } from "vitest";

import { mergeSearchCandidates, type SearchCandidate } from "./search-repository.js";

const base: SearchCandidate = {
  id: "concept-1",
  kind: "CONCEPT",
  title: "Authentication",
  excerpt: "Identity verification",
  knowledgeSpaceId: "space-other",
  knowledgeSpaceName: "Other space",
  score: 0.62,
  matchType: "TEXT",
  conceptId: "concept-1",
};

describe("mergeSearchCandidates", () => {
  it("combines text and semantic matches without duplicating a result", () => {
    const records = mergeSearchCandidates(
      [
        base,
        {
          ...base,
          knowledgeSpaceId: "space-current",
          knowledgeSpaceName: "Current space",
          score: 0.74,
          matchType: "SEMANTIC",
        },
      ],
      "space-current",
      10,
    );

    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      matchType: "HYBRID",
      knowledgeSpaceId: "space-current",
      knowledgeSpaceName: "Current space",
      score: 0.864,
    });
  });

  it("orders by relevance, applies the limit, and keeps result kinds separate", () => {
    const records = mergeSearchCandidates(
      [
        base,
        { ...base, kind: "MESSAGE", id: "message-1", score: 0.9, conceptId: undefined },
        { ...base, id: "concept-2", conceptId: "concept-2", score: 0.3 },
      ],
      "space-current",
      2,
    );

    expect(records.map((record) => `${record.kind}:${record.id}`)).toEqual([
      "MESSAGE:message-1",
      "CONCEPT:concept-1",
    ]);
  });
});
