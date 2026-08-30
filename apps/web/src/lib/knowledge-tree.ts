import type { KnowledgeTreeNode } from "@conversation-knowledge/shared";

export interface TreeEntry {
  node: KnowledgeTreeNode;
  depth: number;
}

export function flattenKnowledgeTree(nodes: readonly KnowledgeTreeNode[]): TreeEntry[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const children = new Map<string, KnowledgeTreeNode[]>();
  const roots: KnowledgeTreeNode[] = [];

  for (const node of nodes) {
    const parent = node.parentIds.find((parentId) => byId.has(parentId) && parentId !== node.id);
    if (parent === undefined) roots.push(node);
    else children.set(parent, [...(children.get(parent) ?? []), node]);
  }

  const sorted = (items: KnowledgeTreeNode[]): KnowledgeTreeNode[] =>
    items.toSorted((left, right) => left.name.localeCompare(right.name));
  const entries: TreeEntry[] = [];
  const visited = new Set<string>();

  const visit = (node: KnowledgeTreeNode, depth: number): void => {
    if (visited.has(node.id)) return;
    visited.add(node.id);
    entries.push({ node, depth });
    for (const child of sorted(children.get(node.id) ?? [])) visit(child, depth + 1);
  };

  for (const root of sorted(roots)) visit(root, 0);
  for (const node of sorted([...nodes])) visit(node, 0);
  return entries;
}
