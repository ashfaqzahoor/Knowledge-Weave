import type { KnowledgeRetrievalIndex } from "../retrieval/knowledge-retrieval-index.js";
import { roundScore } from "../text/terms.js";
import type { RetrievalEvaluationCases, RetrievalEvaluationMetrics } from "../types.js";

function reciprocalRank(index: number): number {
  return index < 0 ? 0 : 1 / (index + 1);
}

function average(values: readonly number[]): number {
  return values.length === 0
    ? 1
    : roundScore(values.reduce((sum, value) => sum + value, 0) / values.length);
}

export function evaluateRetrieval(
  index: KnowledgeRetrievalIndex,
  cases: RetrievalEvaluationCases,
): RetrievalEvaluationMetrics {
  const relatedRanks = cases.relatedConcepts.map((testCase) =>
    index
      .relatedConcepts(testCase.queryConceptId, testCase.topK)
      .findIndex((item) => item.concept.id === testCase.expectedConceptId),
  );
  const duplicateRanks = cases.duplicates.map((testCase) =>
    index
      .duplicateCandidates(testCase.query, testCase.topK)
      .findIndex((item) => item.concept.id === testCase.expectedConceptId),
  );
  const parentRanks = cases.parents.map((testCase) =>
    index
      .parentCandidates(testCase.queryConceptId, testCase.topK)
      .findIndex((item) => item.concept.id === testCase.expectedParentConceptId),
  );
  const messageRanks = cases.messages.map((testCase) =>
    index
      .searchMessages(testCase.query, testCase.topK)
      .findIndex(
        (item) => item.message.conversationExternalId === testCase.expectedConversationExternalId,
      ),
  );
  const allRanks = [...relatedRanks, ...duplicateRanks, ...parentRanks, ...messageRanks];

  return {
    conceptRecallAtK: average(relatedRanks.map((rank) => (rank >= 0 ? 1 : 0))),
    duplicateRecallAtK: average(duplicateRanks.map((rank) => (rank >= 0 ? 1 : 0))),
    parentRecallAtK: average(parentRanks.map((rank) => (rank >= 0 ? 1 : 0))),
    messageRecallAtK: average(messageRanks.map((rank) => (rank >= 0 ? 1 : 0))),
    meanReciprocalRank: average(allRanks.map(reciprocalRank)),
  };
}
