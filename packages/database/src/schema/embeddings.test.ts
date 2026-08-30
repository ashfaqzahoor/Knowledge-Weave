import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { conceptEmbeddings, messageEmbeddings } from "./index.js";

describe("pgvector embedding schema", () => {
  it.each([
    ["concept_embeddings", conceptEmbeddings],
    ["message_embeddings", messageEmbeddings],
  ] as const)("defines a fixed-width cosine index for %s", (_name, table) => {
    const config = getTableConfig(table);
    const embeddingColumn = config.columns.find((column) => column.name === "embedding");
    const cosineIndex = config.indexes.find(
      (index) => index.config.name?.endsWith("_cosine_idx") ?? false,
    );

    expect(embeddingColumn?.getSQLType()).toBe("vector(384)");
    expect(cosineIndex?.config.method).toBe("hnsw");
    expect(cosineIndex?.config.columns[0]).toMatchObject({
      indexConfig: { opClass: "vector_cosine_ops" },
    });
  });

  it("keeps only one embedding per entity and model", () => {
    const conceptIndexes = getTableConfig(conceptEmbeddings).indexes;
    const messageIndexes = getTableConfig(messageEmbeddings).indexes;

    expect(
      conceptIndexes.some(
        (index) =>
          index.config.unique && index.config.name === "concept_embeddings_concept_model_unique",
      ),
    ).toBe(true);
    expect(
      messageIndexes.some(
        (index) =>
          index.config.unique && index.config.name === "message_embeddings_message_model_unique",
      ),
    ).toBe(true);
  });
});
