import { getTableConfig } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";

import { knowledgeSuggestions } from "./index.js";

describe("knowledge inbox schema", () => {
  it("deduplicates only concurrent pending suggestions", () => {
    const config = getTableConfig(knowledgeSuggestions);
    const index = config.indexes.find(
      (candidate) => candidate.config.name === "knowledge_suggestions_pending_dedup_unique",
    );

    expect(index?.config.unique).toBe(true);
    expect(index?.config.columns).toHaveLength(2);
    expect(index?.config.where).toBeDefined();
  });

  it("keeps review state protected by a database check", () => {
    const checks = getTableConfig(knowledgeSuggestions).checks.map((check) => check.name);

    expect(checks).toContain("knowledge_suggestions_review_state_valid");
    expect(checks).toContain("knowledge_suggestions_confidence_range");
  });
});
