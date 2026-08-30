import { normalizeConceptName, roundScore } from "../text/terms.js";
import type {
  EngineMetrics,
  GoldenKnowledgeFixture,
  KnowledgeConcept,
  KnowledgeEngineResult,
} from "../types.js";

function conceptNames(concept: KnowledgeConcept): Set<string> {
  return new Set(
    [concept.name, ...concept.aliases].map(normalizeConceptName).filter((name) => name.length > 0),
  );
}

function findConcept(
  result: KnowledgeEngineResult,
  expectedNames: readonly string[],
): KnowledgeConcept | undefined {
  const normalizedExpected = new Set(expectedNames.map(normalizeConceptName));
  return result.concepts.find((concept) => {
    const names = conceptNames(concept);
    return [...normalizedExpected].some((name) => names.has(name));
  });
}

function divide(numerator: number, denominator: number): number {
  return denominator === 0 ? 1 : roundScore(numerator / denominator);
}

function sourceIsTraceable(source: KnowledgeConcept["sources"][number]): boolean {
  if (
    source.provider.length === 0 ||
    source.conversationExternalId.length === 0 ||
    source.extractorVersion.length === 0
  ) {
    return false;
  }

  if (source.origin === "conversation-metadata") {
    return source.messageHashes.length === 0;
  }

  if (source.messageStart === undefined || source.messageEnd === undefined) {
    return false;
  }

  return (
    source.messageStart >= 0 &&
    source.messageEnd >= source.messageStart &&
    source.messageHashes.length === source.messageEnd - source.messageStart + 1
  );
}

export function evaluateKnowledgeResult(
  result: KnowledgeEngineResult,
  golden: GoldenKnowledgeFixture,
): EngineMetrics {
  const expectedConcepts = golden.concepts.map((concept) => ({
    ...concept,
    names: [concept.name, ...(concept.aliases ?? [])],
  }));
  const matchedConcepts = expectedConcepts.filter((expected) =>
    findConcept(result, expected.names),
  ).length;
  const matchedProducedConcepts = result.concepts.filter((concept) =>
    expectedConcepts.some((expected) => {
      const names = conceptNames(concept);
      return expected.names.map(normalizeConceptName).some((name) => names.has(name));
    }),
  ).length;

  const requiredMerges = golden.duplicateExpectations.filter(
    (expectation): expectation is Extract<typeof expectation, { mustMerge: true }> =>
      expectation.mustMerge,
  );
  const successfulMerges = requiredMerges.filter((expectation) => {
    const expectedNames = expectation.phrases.map(normalizeConceptName);
    return result.concepts.some((concept) => {
      const names = conceptNames(concept);
      return expectedNames.every((name) => names.has(name));
    });
  }).length;

  const mustRemainSeparate = golden.duplicateExpectations.filter(
    (expectation): expectation is Extract<typeof expectation, { mustMerge: false }> =>
      !expectation.mustMerge,
  );
  const falseMerges = mustRemainSeparate.filter((expectation) => {
    const concepts = expectation.concepts
      .map((conceptId) => golden.concepts.find((concept) => concept.id === conceptId))
      .filter(
        (concept): concept is GoldenKnowledgeFixture["concepts"][number] => concept !== undefined,
      )
      .map((concept) => findConcept(result, [concept.name, ...(concept.aliases ?? [])]));
    return concepts.length >= 2 && new Set(concepts.map((concept) => concept?.id)).size === 1;
  }).length;

  const matchedRelationships = golden.relationships.filter((expected) => {
    const sourceExpected = golden.concepts.find((concept) => concept.id === expected.source);
    const targetExpected = golden.concepts.find((concept) => concept.id === expected.target);
    if (sourceExpected === undefined || targetExpected === undefined) {
      return false;
    }

    const source = findConcept(result, [sourceExpected.name, ...(sourceExpected.aliases ?? [])]);
    const target = findConcept(result, [targetExpected.name, ...(targetExpected.aliases ?? [])]);
    if (source === undefined || target === undefined) {
      return false;
    }

    if (expected.type === "PART_OF") {
      return result.hierarchyCandidates.some(
        (candidate) => candidate.conceptId === source.id && candidate.parentConceptId === target.id,
      );
    }

    return result.relationships.some(
      (relationship) =>
        new Set([relationship.sourceConceptId, relationship.targetConceptId]).has(source.id) &&
        new Set([relationship.sourceConceptId, relationship.targetConceptId]).has(target.id),
    );
  }).length;

  const tracedConcepts = result.concepts.filter(
    (concept) => concept.sources.length > 0 && concept.sources.every(sourceIsTraceable),
  ).length;

  return {
    expectedConcepts: expectedConcepts.length,
    producedConcepts: result.concepts.length,
    matchedConcepts,
    conceptPrecision: divide(matchedProducedConcepts, result.concepts.length),
    conceptRecall: divide(matchedConcepts, expectedConcepts.length),
    duplicateMergeRecall: divide(successfulMerges, requiredMerges.length),
    falseMergeRate: divide(falseMerges, mustRemainSeparate.length),
    relationshipRecall: divide(matchedRelationships, golden.relationships.length),
    sourceTraceabilityCompleteness: divide(tracedConcepts, result.concepts.length),
  };
}
