import { and, cosineDistance, desc, eq, ne, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  conversations,
  knowledgeSpaces,
  messageEmbeddings,
  messages,
  sources,
  workspaces,
} from "../schema/index.js";

export interface AskContextInput {
  knowledgeSpaceId: string;
  question: string;
  mode?: "HYBRID" | "TEXT" | "SEMANTIC";
  scope?: "SPACE" | "WORKSPACE";
  limit?: number;
  queryVector?: readonly number[];
  embeddingModel?: string;
}

export interface AskConceptRecord {
  id: string;
  canonicalName: string;
  description: string | null;
  confidence: number;
  sourceCount: number;
}

export interface AskMessageRecord {
  id: string;
  conversationId: string;
  conversationTitle: string | null;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  position: number;
  content: string;
  sourceUrl: string | null;
}

export interface AskContextResult {
  workspaceId: string;
  spaceId: string;
  spaceName: string;
  concepts: AskConceptRecord[];
  messages: AskMessageRecord[];
}

export class AskKnowledgeRepository {
  public constructor(private readonly database: Database) {}

  private async ownedScope(ownerId: string, knowledgeSpaceId: string) {
    const [owned] = await this.database
      .select({
        spaceId: knowledgeSpaces.id,
        spaceName: knowledgeSpaces.name,
        workspaceId: knowledgeSpaces.workspaceId,
      })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    return owned;
  }

  public async getContext(
    ownerId: string,
    input: AskContextInput,
  ): Promise<AskContextResult | undefined> {
    const owned = await this.ownedScope(ownerId, input.knowledgeSpaceId);
    if (owned === undefined) return undefined;

    const limit = Math.max(1, Math.min(25, input.limit ?? 12));
    const mode = input.mode ?? "HYBRID";
    const useText = mode === "TEXT" || mode === "HYBRID";
    const useSemantic =
      (mode === "SEMANTIC" || mode === "HYBRID") &&
      input.queryVector !== undefined &&
      input.embeddingModel !== undefined;

    const textQuery = sql`websearch_to_tsquery('simple', ${input.question})`;
    const conceptDocument = sql`setweight(to_tsvector('simple', ${concepts.canonicalName}), 'A') || setweight(to_tsvector('simple', coalesce(${concepts.description}, '')), 'B')`;
    const messageDocument = sql`to_tsvector('simple', ${messages.content})`;

    const conceptSourceCount =
      sql<number>`coalesce((select count(*)::int from ${sources} where ${sources.conceptId} = ${concepts.id}), 0)`.mapWith(
        Number,
      );

    const baseConceptConditions = [
      eq(knowledgeSpaces.workspaceId, owned.workspaceId),
      ne(concepts.status, "MERGED"),
    ];
    if (input.scope !== "WORKSPACE") {
      baseConceptConditions.push(eq(knowledgeSpaces.id, owned.spaceId));
    }

    const conceptCandidates = new Map<string, AskConceptRecord & { score: number }>();

    // 1. Keyword search for concepts
    if (useText) {
      const textMatches = await this.database
        .select({
          id: concepts.id,
          canonicalName: concepts.canonicalName,
          description: concepts.description,
          confidence: concepts.confidence,
          sourceCount: conceptSourceCount,
          rank: sql<number>`ts_rank_cd(${conceptDocument}, ${textQuery})`.mapWith(Number),
        })
        .from(conceptSpaces)
        .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
        .innerJoin(knowledgeSpaces, eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...baseConceptConditions, sql`${conceptDocument} @@ ${textQuery}`))
        .orderBy(desc(sql`ts_rank_cd(${conceptDocument}, ${textQuery})`))
        .limit(limit);

      for (const row of textMatches) {
        conceptCandidates.set(row.id, {
          id: row.id,
          canonicalName: row.canonicalName,
          description: row.description,
          confidence: row.confidence,
          sourceCount: row.sourceCount,
          score: 0.5 + row.rank,
        });
      }
    }

    // 2. Semantic search for concepts
    if (useSemantic && input.queryVector) {
      const distance = cosineDistance(conceptEmbeddings.embedding, [...input.queryVector]);
      const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
      const semanticMatches = await this.database
        .select({
          id: concepts.id,
          canonicalName: concepts.canonicalName,
          description: concepts.description,
          confidence: concepts.confidence,
          sourceCount: conceptSourceCount,
          similarity,
        })
        .from(conceptEmbeddings)
        .innerJoin(concepts, eq(conceptEmbeddings.conceptId, concepts.id))
        .innerJoin(conceptSpaces, eq(conceptSpaces.conceptId, concepts.id))
        .innerJoin(knowledgeSpaces, eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaces.id))
        .where(
          and(
            ...baseConceptConditions,
            eq(conceptEmbeddings.model, input.embeddingModel!),
            sql`${distance} <= 0.85`,
          ),
        )
        .orderBy(distance)
        .limit(limit);

      for (const row of semanticMatches) {
        const existing = conceptCandidates.get(row.id);
        const score = existing ? existing.score + row.similarity * 0.5 : row.similarity;
        conceptCandidates.set(row.id, {
          id: row.id,
          canonicalName: row.canonicalName,
          description: row.description,
          confidence: row.confidence,
          sourceCount: row.sourceCount,
          score,
        });
      }
    }

    // 3. If no matching concepts found via search, load top concepts in the space so query answering has grounded context
    if (conceptCandidates.size === 0) {
      const fallbackConcepts = await this.database
        .select({
          id: concepts.id,
          canonicalName: concepts.canonicalName,
          description: concepts.description,
          confidence: concepts.confidence,
          sourceCount: conceptSourceCount,
        })
        .from(conceptSpaces)
        .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
        .innerJoin(knowledgeSpaces, eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...baseConceptConditions))
        .orderBy(desc(conceptSourceCount), desc(concepts.confidence))
        .limit(limit);

      for (const row of fallbackConcepts) {
        conceptCandidates.set(row.id, {
          ...row,
          score: 0.1,
        });
      }
    }

    const sortedConcepts = [...conceptCandidates.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ id, canonicalName, description, confidence, sourceCount }) => ({
        id,
        canonicalName,
        description,
        confidence,
        sourceCount,
      }));

    // 4. Retrieve messages matching question or linked to top concepts
    const messageCandidates = new Map<string, AskMessageRecord & { score: number }>();
    const baseMessageConditions = [eq(conversations.workspaceId, owned.workspaceId)];
    if (input.scope !== "WORKSPACE") {
      baseMessageConditions.push(eq(conversations.knowledgeSpaceId, owned.spaceId));
    }

    if (useText) {
      const messageMatches = await this.database
        .select({
          id: messages.id,
          conversationId: conversations.id,
          conversationTitle: conversations.title,
          provider: conversations.provider,
          position: messages.position,
          content: messages.content,
          sourceUrl: conversations.sourceUrl,
          rank: sql<number>`ts_rank_cd(${messageDocument}, ${textQuery})`.mapWith(Number),
        })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...baseMessageConditions, sql`${messageDocument} @@ ${textQuery}`))
        .orderBy(desc(sql`ts_rank_cd(${messageDocument}, ${textQuery})`), messages.position)
        .limit(limit);

      for (const row of messageMatches) {
        messageCandidates.set(row.id, {
          ...row,
          score: 0.5 + row.rank,
        });
      }
    }

    if (useSemantic && input.queryVector) {
      const distance = cosineDistance(messageEmbeddings.embedding, [...input.queryVector]);
      const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
      const semanticMessages = await this.database
        .select({
          id: messages.id,
          conversationId: conversations.id,
          conversationTitle: conversations.title,
          provider: conversations.provider,
          position: messages.position,
          content: messages.content,
          sourceUrl: conversations.sourceUrl,
          similarity,
        })
        .from(messageEmbeddings)
        .innerJoin(messages, eq(messageEmbeddings.messageId, messages.id))
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
        .where(
          and(
            ...baseMessageConditions,
            eq(messageEmbeddings.model, input.embeddingModel!),
            sql`${distance} <= 0.85`,
          ),
        )
        .orderBy(distance)
        .limit(limit);

      for (const row of semanticMessages) {
        const existing = messageCandidates.get(row.id);
        const score = existing ? existing.score + row.similarity * 0.5 : row.similarity;
        messageCandidates.set(row.id, {
          ...row,
          score,
        });
      }
    }

    // 5. Also pull in source messages for the top concepts if messageCandidates is small
    const topConceptIds = sortedConcepts.slice(0, 3).map((c) => c.id);
    if (topConceptIds.length > 0 && messageCandidates.size < limit) {
      const conceptSourceMessages = await this.database
        .select({
          id: messages.id,
          conversationId: conversations.id,
          conversationTitle: conversations.title,
          provider: conversations.provider,
          position: messages.position,
          content: messages.content,
          sourceUrl: conversations.sourceUrl,
        })
        .from(sources)
        .innerJoin(conversations, eq(sources.conversationId, conversations.id))
        .innerJoin(
          messages,
          and(
            eq(messages.conversationId, conversations.id),
            sql`${messages.position} >= ${sources.startPosition}`,
            sql`${messages.position} <= ${sources.endPosition}`,
          ),
        )
        .where(and(...baseMessageConditions, sql`${sources.conceptId} in ${topConceptIds}`))
        .limit(limit - messageCandidates.size);

      for (const row of conceptSourceMessages) {
        if (!messageCandidates.has(row.id)) {
          messageCandidates.set(row.id, {
            ...row,
            score: 0.3,
          });
        }
      }
    }

    const sortedMessages = [...messageCandidates.values()]
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map(({ id, conversationId, conversationTitle, provider, position, content, sourceUrl }) => ({
        id,
        conversationId,
        conversationTitle,
        provider,
        position,
        content,
        sourceUrl,
      }));

    return {
      workspaceId: owned.workspaceId,
      spaceId: owned.spaceId,
      spaceName: owned.spaceName,
      concepts: sortedConcepts,
      messages: sortedMessages,
    };
  }
}
