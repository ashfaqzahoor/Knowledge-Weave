import type { NormalizedConversation } from "@conversation-knowledge/importers";

import { cosineSimilarity, embedText } from "../embeddings/local-embedding.js";
import { normalizeConceptName, roundScore, termSet } from "../text/terms.js";
import type {
  ConceptEmbeddingRecord,
  KnowledgeConcept,
  KnowledgeEngineResult,
  MessageEmbeddingRecord,
  RankedConcept,
  RankedMessage,
} from "../types.js";

function assertTopK(topK: number): void {
  if (!Number.isInteger(topK) || topK < 1) {
    throw new Error("topK must be a positive integer.");
  }
}

function overlap(left: string, right: string): number {
  const leftTerms = termSet(left);
  const rightTerms = termSet(right);
  if (leftTerms.size === 0 || rightTerms.size === 0) {
    return 0;
  }

  return (
    [...leftTerms].filter((term) => rightTerms.has(term)).length /
    Math.min(leftTerms.size, rightTerms.size)
  );
}

function sourceText(
  concept: KnowledgeConcept,
  conversationsById: ReadonlyMap<string, NormalizedConversation>,
): string {
  const evidence = concept.sources.flatMap((source) => {
    const conversation = conversationsById.get(source.conversationExternalId);
    if (conversation === undefined) {
      return [];
    }

    if (source.origin === "conversation-metadata") {
      return [conversation.title ?? ""];
    }

    return conversation.messages
      .filter(
        (message) =>
          message.index >= (source.messageStart ?? 0) &&
          message.index <= (source.messageEnd ?? Number.MAX_SAFE_INTEGER),
      )
      .map((message) => message.content);
  });

  return [concept.name, ...concept.aliases, ...evidence].join("\n");
}

function rankConcepts(
  queryVector: readonly number[],
  records: readonly ConceptEmbeddingRecord[],
  conceptsById: ReadonlyMap<string, KnowledgeConcept>,
  topK: number,
  excludedConceptId?: string,
): RankedConcept[] {
  return records
    .filter((record) => record.conceptId !== excludedConceptId)
    .flatMap((record): RankedConcept[] => {
      const concept = conceptsById.get(record.conceptId);
      return concept === undefined
        ? []
        : [
            {
              concept,
              score: roundScore(cosineSimilarity(queryVector, record.embedding.vector)),
              signals: ["local-embedding-cosine"],
            },
          ];
    })
    .sort(
      (left, right) => right.score - left.score || left.concept.id.localeCompare(right.concept.id),
    )
    .slice(0, topK);
}

export class KnowledgeRetrievalIndex {
  public readonly conceptEmbeddings: readonly ConceptEmbeddingRecord[];
  public readonly messageEmbeddings: readonly MessageEmbeddingRecord[];

  private readonly conceptsById: ReadonlyMap<string, KnowledgeConcept>;
  private readonly hierarchyScores: ReadonlyMap<string, number>;

  public constructor(
    private readonly result: KnowledgeEngineResult,
    conversations: readonly NormalizedConversation[],
  ) {
    const conversationsById = new Map(
      conversations.map((conversation) => [conversation.externalId, conversation]),
    );
    this.conceptsById = new Map(result.concepts.map((concept) => [concept.id, concept]));
    this.hierarchyScores = new Map(
      result.hierarchyCandidates.map((candidate) => [
        `${candidate.conceptId}:${candidate.parentConceptId}`,
        candidate.confidence,
      ]),
    );
    this.conceptEmbeddings = result.concepts.map((concept) => {
      const text = sourceText(concept, conversationsById);
      return { conceptId: concept.id, text, embedding: embedText(text) };
    });
    this.messageEmbeddings = conversations.flatMap((conversation) =>
      conversation.messages.map((message) => ({
        id: `${conversation.externalId}:${message.index}`,
        conversationExternalId: conversation.externalId,
        ...(conversation.title === undefined ? {} : { conversationTitle: conversation.title }),
        ...(message.externalId === undefined ? {} : { messageExternalId: message.externalId }),
        messageIndex: message.index,
        role: message.role,
        content: message.content,
        contentHash: message.contentHash,
        embedding: embedText(`${conversation.title ?? ""}\n${message.content}`),
      })),
    );
  }

  public relatedConcepts(conceptId: string, topK: number): RankedConcept[] {
    assertTopK(topK);
    const query = this.conceptEmbeddings.find((record) => record.conceptId === conceptId);
    if (query === undefined) {
      throw new Error(`Unknown concept: ${conceptId}.`);
    }

    return rankConcepts(
      query.embedding.vector,
      this.conceptEmbeddings,
      this.conceptsById,
      topK,
      conceptId,
    );
  }

  public duplicateCandidates(query: string, topK: number): RankedConcept[] {
    assertTopK(topK);
    const normalizedQuery = normalizeConceptName(query);
    const embedding = embedText(query);

    return rankConcepts(
      embedding.vector,
      this.conceptEmbeddings,
      this.conceptsById,
      this.conceptEmbeddings.length,
    )
      .map((item) => {
        const names = [item.concept.name, ...item.concept.aliases];
        const exact = names.some((name) => normalizeConceptName(name) === normalizedQuery);
        const nameOverlap = Math.max(...names.map((name) => overlap(query, name)));
        return {
          ...item,
          score: roundScore(exact ? 1 : item.score * 0.7 + nameOverlap * 0.3),
          signals: [
            ...item.signals,
            ...(exact ? ["normalized-name-match"] : []),
            ...(nameOverlap > 0 ? ["name-term-overlap"] : []),
          ],
        };
      })
      .sort(
        (left, right) =>
          right.score - left.score || left.concept.id.localeCompare(right.concept.id),
      )
      .slice(0, topK);
  }

  public parentCandidates(conceptId: string, topK: number): RankedConcept[] {
    assertTopK(topK);
    return this.relatedConcepts(conceptId, this.conceptEmbeddings.length)
      .map((item) => {
        const hierarchyScore = this.hierarchyScores.get(`${conceptId}:${item.concept.id}`) ?? 0;
        return {
          ...item,
          score: roundScore(item.score * 0.55 + hierarchyScore * 0.45),
          signals: [...item.signals, ...(hierarchyScore > 0 ? ["hierarchy-candidate"] : [])],
        };
      })
      .sort(
        (left, right) =>
          right.score - left.score || left.concept.id.localeCompare(right.concept.id),
      )
      .slice(0, topK);
  }

  public searchMessages(query: string, topK: number): RankedMessage[] {
    assertTopK(topK);
    const queryEmbedding = embedText(query);
    return this.messageEmbeddings
      .map((message) => ({
        message,
        score: roundScore(cosineSimilarity(queryEmbedding.vector, message.embedding.vector)),
      }))
      .sort(
        (left, right) =>
          right.score - left.score || left.message.id.localeCompare(right.message.id),
      )
      .slice(0, topK);
  }
}

export function createKnowledgeRetrievalIndex(
  result: KnowledgeEngineResult,
  conversations: readonly NormalizedConversation[],
): KnowledgeRetrievalIndex {
  return new KnowledgeRetrievalIndex(result, conversations);
}
