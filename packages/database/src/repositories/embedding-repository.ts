import { and, cosineDistance, eq, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  conceptEmbeddings,
  concepts,
  conversations,
  messageEmbeddings,
  messages,
  workspaces,
  type Concept,
  type ConceptEmbedding,
  type Message,
  type MessageEmbedding,
} from "../schema/index.js";

const EMBEDDING_DIMENSIONS = 384;

export interface SaveConceptEmbeddingInput {
  conceptId: string;
  model: string;
  contentHash: string;
  vector: readonly number[];
}

export interface SaveMessageEmbeddingInput {
  messageId: string;
  model: string;
  contentHash: string;
  vector: readonly number[];
}

export interface ConceptSimilarityResult {
  concept: Concept;
  similarity: number;
}

export interface MessageSimilarityResult {
  message: Message;
  conversationId: string;
  similarity: number;
}

function validatedVector(vector: readonly number[]): number[] {
  if (vector.length !== EMBEDDING_DIMENSIONS) {
    throw new Error(
      `Expected ${EMBEDDING_DIMENSIONS} embedding dimensions, received ${vector.length}.`,
    );
  }
  if (!vector.every(Number.isFinite)) {
    throw new Error("Embedding vectors must contain only finite numbers.");
  }
  return [...vector];
}

function assertTopK(topK: number): void {
  if (!Number.isInteger(topK) || topK < 1 || topK > 100) {
    throw new Error("topK must be an integer between 1 and 100.");
  }
}

export class EmbeddingRepository {
  public constructor(private readonly database: Database) {}

  public async saveConcept(input: SaveConceptEmbeddingInput): Promise<ConceptEmbedding> {
    const vector = validatedVector(input.vector);
    const [embedding] = await this.database
      .insert(conceptEmbeddings)
      .values({ ...input, embedding: vector })
      .onConflictDoUpdate({
        target: [conceptEmbeddings.conceptId, conceptEmbeddings.model],
        set: { contentHash: input.contentHash, embedding: vector, updatedAt: new Date() },
      })
      .returning();

    if (embedding === undefined) {
      throw new Error("Concept embedding upsert did not return a row.");
    }
    return embedding;
  }

  public async saveMessage(input: SaveMessageEmbeddingInput): Promise<MessageEmbedding> {
    const vector = validatedVector(input.vector);
    const [embedding] = await this.database
      .insert(messageEmbeddings)
      .values({ ...input, embedding: vector })
      .onConflictDoUpdate({
        target: [messageEmbeddings.messageId, messageEmbeddings.model],
        set: { contentHash: input.contentHash, embedding: vector, updatedAt: new Date() },
      })
      .returning();

    if (embedding === undefined) {
      throw new Error("Message embedding upsert did not return a row.");
    }
    return embedding;
  }

  public async nearestConcepts(input: {
    ownerId: string;
    workspaceId: string;
    model: string;
    vector: readonly number[];
    topK: number;
    excludeConceptId?: string;
  }): Promise<ConceptSimilarityResult[]> {
    assertTopK(input.topK);
    const vector = validatedVector(input.vector);
    const distance = cosineDistance(conceptEmbeddings.embedding, vector);
    const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
    const conditions = [
      eq(workspaces.ownerId, input.ownerId),
      eq(concepts.workspaceId, input.workspaceId),
      eq(conceptEmbeddings.model, input.model),
    ];
    if (input.excludeConceptId !== undefined) {
      conditions.push(sql`${concepts.id} <> ${input.excludeConceptId}`);
    }

    return this.database
      .select({ concept: concepts, similarity })
      .from(conceptEmbeddings)
      .innerJoin(concepts, eq(conceptEmbeddings.conceptId, concepts.id))
      .innerJoin(workspaces, eq(concepts.workspaceId, workspaces.id))
      .where(and(...conditions))
      .orderBy(distance)
      .limit(input.topK);
  }

  public async nearestMessages(input: {
    ownerId: string;
    workspaceId: string;
    model: string;
    vector: readonly number[];
    topK: number;
  }): Promise<MessageSimilarityResult[]> {
    assertTopK(input.topK);
    const vector = validatedVector(input.vector);
    const distance = cosineDistance(messageEmbeddings.embedding, vector);
    const similarity = sql<number>`1 - (${distance})`.mapWith(Number);

    return this.database
      .select({ message: messages, conversationId: conversations.id, similarity })
      .from(messageEmbeddings)
      .innerJoin(messages, eq(messageEmbeddings.messageId, messages.id))
      .innerJoin(conversations, eq(messages.conversationId, conversations.id))
      .innerJoin(workspaces, eq(conversations.workspaceId, workspaces.id))
      .where(
        and(
          eq(workspaces.ownerId, input.ownerId),
          eq(conversations.workspaceId, input.workspaceId),
          eq(messageEmbeddings.model, input.model),
        ),
      )
      .orderBy(distance)
      .limit(input.topK);
  }
}
