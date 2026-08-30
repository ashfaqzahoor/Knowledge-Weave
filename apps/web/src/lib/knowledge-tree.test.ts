import { describe, expect, it } from "vitest";

import { flattenKnowledgeTree } from "./knowledge-tree.js";

const node = (id: string, name: string, parentIds: string[] = []) => ({
  id,
  name,
  confidence: 0.8,
  parentIds,
  sourceCount: 1,
});

describe("flattenKnowledgeTree", () => {
  it("derives a stable hierarchy from generated parent relationships", () => {
    const result = flattenKnowledgeTree([
      node("child", "Child", ["parent"]),
      node("parent", "Parent"),
      node("root", "Another root"),
    ]);
    expect(result.map(({ node: item, depth }) => [item.id, depth])).toEqual([
      ["root", 0],
      ["parent", 0],
      ["child", 1],
    ]);
  });

  it("renders cyclic or disconnected data once instead of recursing forever", () => {
    const result = flattenKnowledgeTree([node("a", "A", ["b"]), node("b", "B", ["a"])]);
    expect(result.map(({ node: item }) => item.id).toSorted()).toEqual(["a", "b"]);
  });
});
