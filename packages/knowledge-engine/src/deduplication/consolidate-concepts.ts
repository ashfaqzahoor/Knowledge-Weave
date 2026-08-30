import { uniqueSources } from "../provenance/sources.js";
import { acronymFor, stableId } from "../text/terms.js";
import type {
  ConceptCandidate,
  DuplicateCandidate,
  KnowledgeConcept,
  SimilarityRecord,
} from "../types.js";

interface ConsolidationResult {
  concepts: KnowledgeConcept[];
  duplicateCandidates: DuplicateCandidate[];
  candidateToConceptId: ReadonlyMap<string, string>;
}

class DisjointSet {
  private readonly parents = new Map<string, string>();

  public add(value: string): void {
    this.parents.set(value, value);
  }

  public find(value: string): string {
    const parent = this.parents.get(value);
    if (parent === undefined || parent === value) {
      return value;
    }

    const root = this.find(parent);
    this.parents.set(value, root);
    return root;
  }

  public union(left: string, right: string): void {
    const leftRoot = this.find(left);
    const rightRoot = this.find(right);
    if (leftRoot !== rightRoot) {
      this.parents.set(rightRoot, leftRoot);
    }
  }
}

function chooseCanonical(candidates: readonly ConceptCandidate[]): ConceptCandidate {
  return [...candidates].sort((left, right) => {
    const leftMatchesExpansion = candidates.some(
      (candidate) => acronymFor(candidate.name) === left.name.toUpperCase(),
    );
    const rightMatchesExpansion = candidates.some(
      (candidate) => acronymFor(candidate.name) === right.name.toUpperCase(),
    );

    if (leftMatchesExpansion !== rightMatchesExpansion) {
      return leftMatchesExpansion ? -1 : 1;
    }

    const sourceDifference = right.sources.length - left.sources.length;
    return sourceDifference !== 0
      ? sourceDifference
      : left.normalizedName.localeCompare(right.normalizedName);
  })[0] as ConceptCandidate;
}

export function consolidateConcepts(
  candidates: readonly ConceptCandidate[],
  similarities: readonly SimilarityRecord[],
): ConsolidationResult {
  const candidateById = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const sets = new DisjointSet();
  const duplicateCandidates: DuplicateCandidate[] = [];

  for (const candidate of candidates) {
    sets.add(candidate.id);
  }

  for (const similarity of similarities) {
    if (similarity.score < 0.65) {
      continue;
    }

    const recommendation = similarity.score >= 0.94 ? "MERGE" : "REVIEW";
    duplicateCandidates.push({
      leftCandidateId: similarity.leftCandidateId,
      rightCandidateId: similarity.rightCandidateId,
      confidence: similarity.score,
      recommendation,
      signals: similarity.signals,
    });

    if (recommendation === "MERGE") {
      sets.union(similarity.leftCandidateId, similarity.rightCandidateId);
    }
  }

  const groups = new Map<string, ConceptCandidate[]>();
  for (const candidate of candidates) {
    const root = sets.find(candidate.id);
    const group = groups.get(root) ?? [];
    group.push(candidate);
    groups.set(root, group);
  }

  const candidateToConceptId = new Map<string, string>();
  const concepts = [...groups.values()]
    .map((group): KnowledgeConcept => {
      const canonical = chooseCanonical(group);
      const identity = group
        .map((candidate) => candidate.normalizedName)
        .sort()
        .join("|");
      const id = stableId("concept", identity);
      const names = new Set(group.flatMap((candidate) => [candidate.name, ...candidate.aliases]));
      names.delete(canonical.name);

      for (const candidate of group) {
        candidateToConceptId.set(candidate.id, id);
      }

      return {
        id,
        name: canonical.name,
        normalizedName: canonical.normalizedName,
        aliases: [...names].sort(),
        sources: uniqueSources(group.flatMap((candidate) => candidate.sources)),
        candidateIds: group.map((candidate) => candidate.id).sort(),
      };
    })
    .sort((left, right) => left.normalizedName.localeCompare(right.normalizedName));

  for (const duplicate of duplicateCandidates) {
    if (
      !candidateById.has(duplicate.leftCandidateId) ||
      !candidateById.has(duplicate.rightCandidateId)
    ) {
      throw new Error("Duplicate candidate references an unknown concept candidate.");
    }
  }

  return {
    concepts,
    duplicateCandidates,
    candidateToConceptId,
  };
}
