import { and, eq, gte, ilike, inArray, lte, ne, or } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  concepts,
  conceptSpaces,
  conversations,
  knowledgeSpaces,
  knowledgeSuggestions,
  messages,
  notes,
  relationships,
  sources,
  tasks,
  workspaces,
  type Concept,
  type KnowledgeSpace,
  type KnowledgeSuggestion,
} from "../schema/index.js";

export interface TreeConceptRecord extends Concept {
  parentIds: string[];
  sourceCount: number;
}

export interface KnowledgeOverviewRecord {
  space: KnowledgeSpace;
  concepts: TreeConceptRecord[];
  pendingSuggestionCount: number;
  noteCount: number;
  openTaskCount: number;
}

export interface ConceptSourceRecord {
  id: string;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  conversationId: string;
  conversationTitle: string | null;
  sourceUrl: string | null;
  startPosition: number;
  endPosition: number;
  messages: {
    id: string;
    position: number;
    role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
    content: string;
  }[];
}

export interface ConceptDetailRecord {
  concept: Concept;
  relationships: {
    id: string;
    direction: "OUTGOING" | "INCOMING";
    type: string;
    conceptId: string;
    conceptName: string;
    confidence: number;
  }[];
  sources: ConceptSourceRecord[];
}

export interface InboxSuggestionRecord {
  suggestion: KnowledgeSuggestion;
  subjectName?: string;
  candidateName?: string;
}

export interface SearchRecord {
  id: string;
  kind: "CONCEPT" | "MESSAGE";
  title: string;
  excerpt: string;
  provider?: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  conceptId?: string;
  conversationId?: string;
  messagePosition?: number;
}

export class KnowledgeQueryRepository {
  public constructor(private readonly database: Database) {}

  private async findOwnedSpace(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<KnowledgeSpace | undefined> {
    const [result] = await this.database
      .select({ space: knowledgeSpaces })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    return result?.space;
  }

  public async overview(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<KnowledgeOverviewRecord | undefined> {
    const space = await this.findOwnedSpace(ownerId, knowledgeSpaceId);
    if (space === undefined) return undefined;

    const conceptRows = await this.database
      .select({ concept: concepts })
      .from(conceptSpaces)
      .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
      .where(
        and(eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaceId), ne(concepts.status, "MERGED")),
      )
      .orderBy(concepts.normalizedName);
    const conceptIds = conceptRows.map((row) => row.concept.id);
    const [parentEdges, sourceRows, pendingRows, noteRows, openTasks] = await Promise.all([
      conceptIds.length === 0
        ? Promise.resolve([])
        : this.database
            .select({
              childId: relationships.sourceConceptId,
              parentId: relationships.targetConceptId,
            })
            .from(relationships)
            .where(
              and(
                eq(relationships.knowledgeSpaceId, knowledgeSpaceId),
                eq(relationships.relationshipType, "PART_OF"),
                eq(relationships.status, "ACCEPTED"),
                inArray(relationships.sourceConceptId, conceptIds),
              ),
            ),
      conceptIds.length === 0
        ? Promise.resolve([])
        : this.database
            .select({ conceptId: sources.conceptId })
            .from(sources)
            .where(inArray(sources.conceptId, conceptIds)),
      this.database
        .select({ id: knowledgeSuggestions.id })
        .from(knowledgeSuggestions)
        .where(
          and(
            eq(knowledgeSuggestions.knowledgeSpaceId, knowledgeSpaceId),
            eq(knowledgeSuggestions.status, "PENDING"),
          ),
        ),
      this.database
        .select({ id: notes.id })
        .from(notes)
        .where(eq(notes.knowledgeSpaceId, knowledgeSpaceId)),
      this.database
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.knowledgeSpaceId, knowledgeSpaceId),
            inArray(tasks.status, ["TODO", "IN_PROGRESS"]),
          ),
        ),
    ]);
    const parents = new Map<string, string[]>();
    for (const edge of parentEdges) {
      parents.set(edge.childId, [...(parents.get(edge.childId) ?? []), edge.parentId]);
    }
    const sourceCounts = new Map<string, number>();
    for (const source of sourceRows) {
      if (source.conceptId !== null) {
        sourceCounts.set(source.conceptId, (sourceCounts.get(source.conceptId) ?? 0) + 1);
      }
    }

    return {
      space,
      concepts: conceptRows.map(({ concept }) => ({
        ...concept,
        parentIds: parents.get(concept.id) ?? [],
        sourceCount: sourceCounts.get(concept.id) ?? 0,
      })),
      pendingSuggestionCount: pendingRows.length,
      noteCount: noteRows.length,
      openTaskCount: openTasks.length,
    };
  }

  public async conceptDetail(
    ownerId: string,
    knowledgeSpaceId: string,
    conceptId: string,
  ): Promise<ConceptDetailRecord | undefined> {
    const space = await this.findOwnedSpace(ownerId, knowledgeSpaceId);
    if (space === undefined) return undefined;
    const [ownedConcept] = await this.database
      .select({ concept: concepts })
      .from(conceptSpaces)
      .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
      .where(and(eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaceId), eq(concepts.id, conceptId)))
      .limit(1);
    if (ownedConcept === undefined) return undefined;

    const edgeRows = await this.database
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.knowledgeSpaceId, knowledgeSpaceId),
          eq(relationships.status, "ACCEPTED"),
          or(
            eq(relationships.sourceConceptId, conceptId),
            eq(relationships.targetConceptId, conceptId),
          ),
        ),
      );
    const relatedIds = [
      ...new Set(
        edgeRows.map((edge) =>
          edge.sourceConceptId === conceptId ? edge.targetConceptId : edge.sourceConceptId,
        ),
      ),
    ];
    const relatedConcepts =
      relatedIds.length === 0
        ? []
        : await this.database
            .select({ id: concepts.id, name: concepts.canonicalName })
            .from(concepts)
            .where(inArray(concepts.id, relatedIds));
    const names = new Map(relatedConcepts.map((concept) => [concept.id, concept.name]));

    const sourceRows = await this.database
      .select({ source: sources, conversation: conversations })
      .from(sources)
      .innerJoin(conversations, eq(sources.conversationId, conversations.id))
      .where(eq(sources.conceptId, conceptId))
      .orderBy(conversations.createdAt, sources.startPosition);
    const sourceViews = await Promise.all(
      sourceRows.map(async ({ source, conversation }): Promise<ConceptSourceRecord> => {
        const sourceMessages = await this.database
          .select({
            id: messages.id,
            position: messages.position,
            role: messages.role,
            content: messages.content,
          })
          .from(messages)
          .where(
            and(
              eq(messages.conversationId, conversation.id),
              gte(messages.position, source.startPosition),
              lte(messages.position, source.endPosition),
            ),
          )
          .orderBy(messages.position);
        return {
          id: source.id,
          provider: conversation.provider,
          conversationId: conversation.id,
          conversationTitle: conversation.title,
          sourceUrl: conversation.sourceUrl,
          startPosition: source.startPosition,
          endPosition: source.endPosition,
          messages: sourceMessages,
        };
      }),
    );

    return {
      concept: ownedConcept.concept,
      relationships: edgeRows.map((edge) => {
        const outgoing = edge.sourceConceptId === conceptId;
        const relatedId = outgoing ? edge.targetConceptId : edge.sourceConceptId;
        return {
          id: edge.id,
          direction: outgoing ? "OUTGOING" : "INCOMING",
          type: edge.relationshipType,
          conceptId: relatedId,
          conceptName: names.get(relatedId) ?? "Unknown concept",
          confidence: edge.confidence,
        };
      }),
      sources: sourceViews,
    };
  }

  public async inbox(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<InboxSuggestionRecord[] | undefined> {
    const space = await this.findOwnedSpace(ownerId, knowledgeSpaceId);
    if (space === undefined) return undefined;
    const pending = await this.database
      .select()
      .from(knowledgeSuggestions)
      .where(
        and(
          eq(knowledgeSuggestions.knowledgeSpaceId, knowledgeSpaceId),
          eq(knowledgeSuggestions.status, "PENDING"),
        ),
      )
      .orderBy(knowledgeSuggestions.createdAt);
    const conceptIds = [
      ...new Set(
        pending
          .flatMap((suggestion) => [suggestion.subjectConceptId, suggestion.candidateConceptId])
          .filter((id): id is string => id !== null),
      ),
    ];
    const conceptRows =
      conceptIds.length === 0
        ? []
        : await this.database
            .select({ id: concepts.id, name: concepts.canonicalName })
            .from(concepts)
            .where(inArray(concepts.id, conceptIds));
    const names = new Map(conceptRows.map((concept) => [concept.id, concept.name]));
    return pending.map((suggestion) => ({
      suggestion,
      ...(suggestion.subjectConceptId === null
        ? {}
        : { subjectName: names.get(suggestion.subjectConceptId) }),
      ...(suggestion.candidateConceptId === null
        ? {}
        : { candidateName: names.get(suggestion.candidateConceptId) }),
    }));
  }

  public async search(
    ownerId: string,
    knowledgeSpaceId: string,
    query: string,
    limit = 30,
  ): Promise<SearchRecord[] | undefined> {
    const space = await this.findOwnedSpace(ownerId, knowledgeSpaceId);
    if (space === undefined) return undefined;
    const pattern = `%${query.trim()}%`;
    const [conceptRows, messageRows] = await Promise.all([
      this.database
        .select({
          id: concepts.id,
          name: concepts.canonicalName,
          description: concepts.description,
        })
        .from(conceptSpaces)
        .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
        .where(
          and(
            eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaceId),
            or(ilike(concepts.canonicalName, pattern), ilike(concepts.description, pattern)),
          ),
        )
        .limit(limit),
      this.database
        .select({ message: messages, conversation: conversations })
        .from(messages)
        .innerJoin(conversations, eq(messages.conversationId, conversations.id))
        .where(
          and(
            eq(conversations.knowledgeSpaceId, knowledgeSpaceId),
            ilike(messages.content, pattern),
          ),
        )
        .limit(limit),
    ]);
    return [
      ...conceptRows.map((concept): SearchRecord => ({
        id: concept.id,
        kind: "CONCEPT",
        title: concept.name,
        excerpt: concept.description ?? "Source-backed concept",
        conceptId: concept.id,
      })),
      ...messageRows.map(({ message, conversation }): SearchRecord => ({
        id: message.id,
        kind: "MESSAGE",
        title: conversation.title ?? "Untitled conversation",
        excerpt: message.content,
        provider: conversation.provider,
        conversationId: conversation.id,
        messagePosition: message.position,
      })),
    ].slice(0, limit);
  }
}
