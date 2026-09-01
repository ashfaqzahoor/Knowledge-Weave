import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { concepts, conversations, messages } from "./index.js";

describe("full-text search schema", () => {
  it.each([
    ["concepts_search_idx", concepts],
    ["conversations_search_idx", conversations],
    ["messages_content_search_idx", messages],
  ] as const)("defines the GIN expression index %s", (name, table) => {
    const index = getTableConfig(table).indexes.find((candidate) => candidate.config.name === name);

    expect(index?.config.method).toBe("gin");
    expect(index?.config.columns).toHaveLength(1);
  });
});
