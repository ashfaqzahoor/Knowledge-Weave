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

export type SearchMode = "TEXT" | "SEMANTIC" | "HYBRID";
export type SearchScope = "SPACE" | "WORKSPACE";
export type SearchKind = "ALL" | "CONCEPT" | "MESSAGE" | "CONVERSATION";
export type SearchProvider = "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
export type SearchMatchType = "TEXT" | "SEMANTIC" | "HYBRID";

export interface SearchInput {
  knowledgeSpaceId: string;
  query: string;
  mode: SearchMode;
  scope: SearchScope;
  kind: SearchKind;
  limit: number;
  provider?: SearchProvider;
  conversationId?: string;
  embeddingModel?: string;
  queryVector?: readonly number[];
}

export interface SearchCandidate {
  id: string;
  kind: Exclude<SearchKind, "ALL">;
  title: string;
  excerpt: string;
  knowledgeSpaceId: string;
  knowledgeSpaceName: string;
  score: number;
  matchType: Exclude<SearchMatchType, "HYBRID">;
  provider?: SearchProvider;
  conceptId?: string;
  conversationId?: string;
  messagePosition?: number;
  sourceUrl?: string;
}

export interface SearchRecord extends Omit<SearchCandidate, "matchType"> {
  matchType: SearchMatchType;
}

export interface SearchSourceRecord {
  id: string;
  title: string;
  provider: SearchProvider;
  knowledgeSpaceId: string;
  knowledgeSpaceName: string;
}

export interface SearchRepositoryResult {
  workspaceId: string;
  records: SearchRecord[];
}

function boundedScore(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function resultKey(record: Pick<SearchCandidate, "kind" | "id">): string {
  return `${record.kind}:${record.id}`;
}

export function mergeSearchCandidates(
  candidates: readonly SearchCandidate[],
  anchorSpaceId: string,
  limit: number,
): SearchRecord[] {
  const records = new Map<string, SearchRecord>();
  for (const candidate of candidates) {
    const key = resultKey(candidate);
    const existing = records.get(key);
    if (existing === undefined) {
      records.set(key, { ...candidate, score: boundedScore(candidate.score) });
      continue;
    }
    const preferCandidateSpace =
      candidate.knowledgeSpaceId === anchorSpaceId && existing.knowledgeSpaceId !== anchorSpaceId;
    const preferred = preferCandidateSpace ? candidate : existing;
    const combinedScore = boundedScore(
      Math.max(existing.score, candidate.score) + Math.min(existing.score, candidate.score) * 0.2,
    );
    records.set(key, {
      ...preferred,
      score: combinedScore,
      matchType: existing.matchType === candidate.matchType ? existing.matchType : "HYBRID",
    });
  }
  return [...records.values()]
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.kind.localeCompare(right.kind) ||
        left.title.localeCompare(right.title),
    )
    .slice(0, limit);
}

function plainExcerpt(value: string | null, fallback: string): string {
  const text = value?.trim() || fallback;
  return text.length <= 600 ? text : `${text.slice(0, 597)}…`;
}

export class SearchRepository {
  public constructor(private readonly database: Database) {}

  private async ownedScope(ownerId: string, knowledgeSpaceId: string) {
    const [owned] = await this.database
      .select({
        spaceId: knowledgeSpaces.id,
        workspaceId: knowledgeSpaces.workspaceId,
      })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    return owned;
  }

  public async listSources(
    ownerId: string,
    input: Pick<SearchInput, "knowledgeSpaceId" | "scope" | "provider">,
  ): Promise<SearchSourceRecord[] | undefined> {
    const owned = await this.ownedScope(ownerId, input.knowledgeSpaceId);
    if (owned === undefined) return undefined;
    const conditions = [eq(conversations.workspaceId, owned.workspaceId)];
    if (input.scope === "SPACE") {
      conditions.push(eq(conversations.knowledgeSpaceId, owned.spaceId));
    }
    if (input.provider !== undefined) conditions.push(eq(conversations.provider, input.provider));
    return this.database
      .select({
        id: conversations.id,
        title: conversations.title,
        provider: conversations.provider,
        knowledgeSpaceId: knowledgeSpaces.id,
        knowledgeSpaceName: knowledgeSpaces.name,
      })
      .from(conversations)
      .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
      .where(and(...conditions))
      .orderBy(knowledgeSpaces.name, conversations.title, conversations.createdAt)
      .limit(500)
      .then((rows) =>
        rows.map((row) => ({
          ...row,
          title: row.title?.trim() || "Untitled conversation",
        })),
      );
  }

  public async search(
    ownerId: string,
    input: SearchInput,
  ): Promise<SearchRepositoryResult | undefined> {
    const owned = await this.ownedScope(ownerId, input.knowledgeSpaceId);
    if (owned === undefined) return undefined;
    const perTypeLimit = Math.min(150, input.limit * 3);
    const candidates: SearchCandidate[] = [];
    const searchConcepts = input.kind === "ALL" || input.kind === "CONCEPT";
    const searchMessages = input.kind === "ALL" || input.kind === "MESSAGE";
    const searchConversations = input.kind === "ALL" || input.kind === "CONVERSATION";
    const useText = input.mode === "TEXT" || input.mode === "HYBRID";
    const useSemantic = input.mode === "SEMANTIC" || input.mode === "HYBRID";
    const textQuery = sql`websearch_to_tsquery('simple', ${input.query})`;
    const conceptDocument = sql`setweight(to_tsvector('simple', ${concepts.canonicalName}), 'A') || setweight(to_tsvector('simple', coalesce(${concepts.description}, '')), 'B')`;
    const messageDocument = sql`to_tsvector('simple', ${messages.content})`;
    const conversationDocument = sql`setweight(to_tsvector('simple', coalesce(${conversations.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${conversations.externalId}, '')), 'B')`;
    const conversationMessageRank = sql`coalesce((
      select max(ts_rank_cd(to_tsvector('simple', search_message.content), ${textQuery}))
      from messages as search_message
      where search_message.conversation_id = ${conversations.id}
      and to_tsvector('simple', search_message.content) @@ ${textQuery}
    ), 0)`;
    const conversationTextMatch = sql`(
      ${conversationDocument} @@ ${textQuery}
      or exists (
        select 1 from messages as search_message
        where search_message.conversation_id = ${conversations.id}
        and to_tsvector('simple', search_message.content) @@ ${textQuery}
      )
    )`;

    if (useText && searchConcepts) {
      const rank = sql<number>`ts_rank_cd(${conceptDocument}, ${textQuery})`.mapWith(Number);
      const conditions = [
        eq(knowledgeSpaces.workspaceId, owned.workspaceId),
        ne(concepts.status, "MERGED"),
        sql`${conceptDocument} @@ ${textQuery}`,
      ];
      if (input.scope === "SPACE") conditions.push(eq(knowledgeSpaces.id, owned.spaceId));
      if (input.provider !== undefined || input.conversationId !== undefined) {
        conditions.push(sql`exists (
          select 1 from ${sources}
          inner join ${conversations} on ${conversations.id} = ${sources.conversationId}
          where ${sources.conceptId} = ${concepts.id}
          and ${conversations.workspaceId} = ${owned.workspaceId}
          ${input.scope === "SPACE" ? sql`and ${conversations.knowledgeSpaceId} = ${owned.spaceId}` : sql``}
          ${input.provider === undefined ? sql`` : sql`and ${conversations.provider} = ${input.provider}`}
          ${input.conversationId === undefined ? sql`` : sql`and ${conversations.id} = ${input.conversationId}`}
        )`);
      }
      const rows = await this.database
        .select({
          id: concepts.id,
          title: concepts.canonicalName,
          description: concepts.description,
          knowledgeSpaceId: knowledgeSpaces.id,
          knowledgeSpaceName: knowledgeSpaces.name,
          rank,
        })
        .from(conceptSpaces)
        .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
        .innerJoin(knowledgeSpaces, eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...conditions))
        .orderBy(desc(rank))
        .limit(perTypeLimit);
      const normalizedQuery = input.query.trim().toLocaleLowerCase();
      candidates.push(
        ...rows.map((row): SearchCandidate => {
          const normalizedTitle = row.title.toLocaleLowerCase();
          const nameBoost =
            normalizedTitle === normalizedQuery
              ? 0.55
              : normalizedTitle.startsWith(normalizedQuery)
                ? 0.25
                : 0;
          return {
            id: row.id,
            kind: "CONCEPT",
            title: row.title,
            excerpt: plainExcerpt(row.description, "Source-backed concept"),
            knowledgeSpaceId: row.knowledgeSpaceId,
            knowledgeSpaceName: row.knowledgeSpaceName,
            score: 0.35 + row.rank + nameBoost,
            matchType: "TEXT",
            conceptId: row.id,
          };
        }),
      );
    }

    if (useText && searchMessages) {
      const rank = sql<number>`ts_rank_cd(${messageDocument}, ${textQuery})`.mapWith(Number);
      const conditions = [
        eq(conversations.workspaceId, owned.workspaceId),
        sql`${messageDocument} @@ ${textQuery}`,
      ];
      if (input.scope === "SPACE") conditions.push(eq(knowledgeSpaces.id, owned.spaceId));
      if (input.provider !== undefined) conditions.push(eq(conversations.provider, input.provider));
      if (input.conversationId !== undefined) {
        conditions.push(eq(conversations.id, input.conversationId));
      }
      const rows = await this.database
        .select({
          id: messages.id,
          content: messages.content,
          position: messages.position,
          provider: conversations.provider,
          conversationId: conversations.id,
          conversationTitle: conversations.title,
          sourceUrl: conversations.sourceUrl,
          knowledgeSpaceId: knowledgeSpaces.id,
          knowledgeSpaceName: knowledgeSpaces.name,
          rank,
        })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...conditions))
        .orderBy(desc(rank), messages.position)
        .limit(perTypeLimit);
      candidates.push(
        ...rows.map((row): SearchCandidate => ({
          id: row.id,
          kind: "MESSAGE",
          title: row.conversationTitle?.trim() || "Untitled conversation",
          excerpt: plainExcerpt(row.content, "Source message"),
          provider: row.provider,
          knowledgeSpaceId: row.knowledgeSpaceId,
          knowledgeSpaceName: row.knowledgeSpaceName,
          score: 0.45 + row.rank,
          matchType: "TEXT",
          conversationId: row.conversationId,
          messagePosition: row.position,
          ...(row.sourceUrl === null ? {} : { sourceUrl: row.sourceUrl }),
        })),
      );
    }

    if (useText && searchConversations) {
      const rank =
        sql<number>`greatest(ts_rank_cd(${conversationDocument}, ${textQuery}), ${conversationMessageRank})`.mapWith(
          Number,
        );
      const conditions = [eq(conversations.workspaceId, owned.workspaceId), conversationTextMatch];
      if (input.scope === "SPACE") conditions.push(eq(knowledgeSpaces.id, owned.spaceId));
      if (input.provider !== undefined) conditions.push(eq(conversations.provider, input.provider));
      if (input.conversationId !== undefined) {
        conditions.push(eq(conversations.id, input.conversationId));
      }
      const rows = await this.database
        .select({
          id: conversations.id,
          title: conversations.title,
          externalId: conversations.externalId,
          messageCount: conversations.messageCount,
          provider: conversations.provider,
          sourceUrl: conversations.sourceUrl,
          knowledgeSpaceId: knowledgeSpaces.id,
          knowledgeSpaceName: knowledgeSpaces.name,
          rank,
        })
        .from(conversations)
        .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
        .where(and(...conditions))
        .orderBy(desc(rank))
        .limit(perTypeLimit);
      const normalizedQuery = input.query.trim().toLocaleLowerCase();
      candidates.push(
        ...rows.map((row): SearchCandidate => {
          const title = row.title?.trim() || "Untitled conversation";
          const normalizedTitle = title.toLocaleLowerCase();
          return {
            id: row.id,
            kind: "CONVERSATION",
            title,
            excerpt: `${row.messageCount} messages · ${row.provider}`,
            provider: row.provider,
            knowledgeSpaceId: row.knowledgeSpaceId,
            knowledgeSpaceName: row.knowledgeSpaceName,
            score:
              0.35 +
              row.rank +
              (normalizedTitle === normalizedQuery
                ? 0.55
                : normalizedTitle.startsWith(normalizedQuery)
                  ? 0.25
                  : 0),
            matchType: "TEXT",
            conversationId: row.id,
            ...(row.sourceUrl === null ? {} : { sourceUrl: row.sourceUrl }),
          };
        }),
      );
    }

    if (
      useSemantic &&
      input.queryVector !== undefined &&
      input.embeddingModel !== undefined &&
      (searchConcepts || searchMessages || searchConversations)
    ) {
      if (input.queryVector.length !== 384 || !input.queryVector.every(Number.isFinite)) {
        throw new Error("Semantic search requires a finite 384-dimensional query vector.");
      }
      if (searchConcepts) {
        const distance = cosineDistance(conceptEmbeddings.embedding, [...input.queryVector]);
        const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
        const conditions = [
          eq(knowledgeSpaces.workspaceId, owned.workspaceId),
          eq(conceptEmbeddings.model, input.embeddingModel),
          ne(concepts.status, "MERGED"),
          sql`${distance} <= 0.88`,
        ];
        if (input.scope === "SPACE") conditions.push(eq(knowledgeSpaces.id, owned.spaceId));
        if (input.provider !== undefined || input.conversationId !== undefined) {
          conditions.push(sql`exists (
            select 1 from ${sources}
            inner join ${conversations} on ${conversations.id} = ${sources.conversationId}
            where ${sources.conceptId} = ${concepts.id}
            and ${conversations.workspaceId} = ${owned.workspaceId}
            ${input.scope === "SPACE" ? sql`and ${conversations.knowledgeSpaceId} = ${owned.spaceId}` : sql``}
            ${input.provider === undefined ? sql`` : sql`and ${conversations.provider} = ${input.provider}`}
            ${input.conversationId === undefined ? sql`` : sql`and ${conversations.id} = ${input.conversationId}`}
          )`);
        }
        const rows = await this.database
          .select({
            id: concepts.id,
            title: concepts.canonicalName,
            description: concepts.description,
            knowledgeSpaceId: knowledgeSpaces.id,
            knowledgeSpaceName: knowledgeSpaces.name,
            similarity,
          })
          .from(conceptEmbeddings)
          .innerJoin(concepts, eq(conceptEmbeddings.conceptId, concepts.id))
          .innerJoin(conceptSpaces, eq(conceptSpaces.conceptId, concepts.id))
          .innerJoin(knowledgeSpaces, eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaces.id))
          .where(and(...conditions))
          .orderBy(distance)
          .limit(perTypeLimit);
        candidates.push(
          ...rows.map((row): SearchCandidate => ({
            id: row.id,
            kind: "CONCEPT",
            title: row.title,
            excerpt: plainExcerpt(row.description, "Semantically related concept"),
            knowledgeSpaceId: row.knowledgeSpaceId,
            knowledgeSpaceName: row.knowledgeSpaceName,
            score: row.similarity,
            matchType: "SEMANTIC",
            conceptId: row.id,
          })),
        );
      }
      if (searchMessages || searchConversations) {
        const distance = cosineDistance(messageEmbeddings.embedding, [...input.queryVector]);
        const similarity = sql<number>`1 - (${distance})`.mapWith(Number);
        const conditions = [
          eq(conversations.workspaceId, owned.workspaceId),
          eq(messageEmbeddings.model, input.embeddingModel),
          sql`${distance} <= 0.88`,
        ];
        if (input.scope === "SPACE") conditions.push(eq(knowledgeSpaces.id, owned.spaceId));
        if (input.provider !== undefined) {
          conditions.push(eq(conversations.provider, input.provider));
        }
        if (input.conversationId !== undefined) {
          conditions.push(eq(conversations.id, input.conversationId));
        }
        const rows = await this.database
          .select({
            id: messages.id,
            content: messages.content,
            position: messages.position,
            provider: conversations.provider,
            conversationId: conversations.id,
            conversationTitle: conversations.title,
            sourceUrl: conversations.sourceUrl,
            knowledgeSpaceId: knowledgeSpaces.id,
            knowledgeSpaceName: knowledgeSpaces.name,
            similarity,
          })
          .from(messageEmbeddings)
          .innerJoin(messages, eq(messageEmbeddings.messageId, messages.id))
          .innerJoin(conversations, eq(messages.conversationId, conversations.id))
          .innerJoin(knowledgeSpaces, eq(conversations.knowledgeSpaceId, knowledgeSpaces.id))
          .where(and(...conditions))
          .orderBy(distance)
          .limit(perTypeLimit);
        if (searchMessages) {
          candidates.push(
            ...rows.map((row): SearchCandidate => ({
              id: row.id,
              kind: "MESSAGE",
              title: row.conversationTitle?.trim() || "Untitled conversation",
              excerpt: plainExcerpt(row.content, "Semantically related source message"),
              provider: row.provider,
              knowledgeSpaceId: row.knowledgeSpaceId,
              knowledgeSpaceName: row.knowledgeSpaceName,
              score: row.similarity,
              matchType: "SEMANTIC",
              conversationId: row.conversationId,
              messagePosition: row.position,
              ...(row.sourceUrl === null ? {} : { sourceUrl: row.sourceUrl }),
            })),
          );
        }
        if (searchConversations) {
          candidates.push(
            ...rows.map((row): SearchCandidate => ({
              id: row.conversationId,
              kind: "CONVERSATION",
              title: row.conversationTitle?.trim() || "Untitled conversation",
              excerpt: `Related source context: ${plainExcerpt(row.content, "source message")}`,
              provider: row.provider,
              knowledgeSpaceId: row.knowledgeSpaceId,
              knowledgeSpaceName: row.knowledgeSpaceName,
              score: row.similarity * 0.95,
              matchType: "SEMANTIC",
              conversationId: row.conversationId,
              messagePosition: row.position,
              ...(row.sourceUrl === null ? {} : { sourceUrl: row.sourceUrl }),
            })),
          );
        }
      }
    }

    return {
      workspaceId: owned.workspaceId,
      records: mergeSearchCandidates(candidates, owned.spaceId, input.limit),
    };
  }
}
