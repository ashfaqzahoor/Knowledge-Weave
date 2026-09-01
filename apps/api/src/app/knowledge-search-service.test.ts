import type { SearchInput, SearchRepository } from "@conversation-knowledge/database";
import { LOCAL_EMBEDDING_MODEL } from "@conversation-knowledge/knowledge-engine";
import { describe, expect, it, vi } from "vitest";

import { KnowledgeSearchService } from "./knowledge-search-service.js";

const input = {
  knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
  query: "signed access tokens",
  mode: "HYBRID" as const,
  scope: "SPACE" as const,
  kind: "ALL" as const,
  limit: 30,
};

describe("KnowledgeSearchService", () => {
  it("adds the local query embedding for hybrid and semantic search", async () => {
    let captured: { ownerId: string; input: SearchInput } | undefined;
    const search = vi.fn((ownerId: string, searchInput: SearchInput) => {
      captured = { ownerId, input: searchInput };
      return Promise.resolve({ workspaceId: "workspace", records: [] });
    });
    const service = new KnowledgeSearchService({ search } as unknown as SearchRepository);

    await service.search("owner", input);

    if (captured === undefined) throw new Error("Search input was not captured.");
    expect(captured.ownerId).toBe("owner");
    expect(captured.input.embeddingModel).toBe(LOCAL_EMBEDDING_MODEL);
    expect(captured.input.queryVector).toHaveLength(384);
    expect(captured.input.queryVector?.every(Number.isFinite)).toBe(true);
  });

  it("does not generate or pass a vector for text-only search", async () => {
    let captured: { ownerId: string; input: SearchInput } | undefined;
    const search = vi.fn((ownerId: string, searchInput: SearchInput) => {
      captured = { ownerId, input: searchInput };
      return Promise.resolve({ workspaceId: "workspace", records: [] });
    });
    const service = new KnowledgeSearchService({ search } as unknown as SearchRepository);

    await service.search("owner", { ...input, mode: "TEXT" });

    expect(captured).toEqual({ ownerId: "owner", input: { ...input, mode: "TEXT" } });
  });
});
