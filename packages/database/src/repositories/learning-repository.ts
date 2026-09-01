import { and, asc, eq, inArray } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  conceptSpaces,
  concepts,
  conversations,
  knowledgeSpaces,
  sources,
  workspaces,
} from "../schema/index.js";

export interface LearningOverviewRecord {
  progress: {
    conceptCount: number;
    multiSourceConceptCount: number;
    sourceCoveragePercent: number;
    note: string;
  };
  coverage: {
    conceptId: string;
    conceptName: string;
    sourceCount: number;
    firstSeenAt: Date;
    lastSeenAt: Date;
  }[];
  timeline: {
    occurredAt: Date;
    conceptName: string;
    conversationId: string;
    conversationTitle: string | null;
    position: number;
  }[];
  gaps: { conceptId: string; conceptName: string; sourceCount: number; explanation: string }[];
  recommendations: { conceptId: string; conceptName: string; action: string; reason: string }[];
}

export class LearningRepository {
  public constructor(private readonly database: Database) {}

  public async overview(
    ownerId: string,
    knowledgeSpaceId: string,
  ): Promise<LearningOverviewRecord | undefined> {
    const [owned] = await this.database
      .select({ id: knowledgeSpaces.id })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    if (owned === undefined) return undefined;
    const placements = await this.database
      .select({ id: concepts.id, name: concepts.canonicalName })
      .from(conceptSpaces)
      .innerJoin(concepts, eq(conceptSpaces.conceptId, concepts.id))
      .where(eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaceId))
      .orderBy(asc(concepts.normalizedName));
    const ids = placements.map((concept) => concept.id);
    const sourceRows =
      ids.length === 0
        ? []
        : await this.database
            .select({
              conceptId: sources.conceptId,
              createdAt: sources.createdAt,
              conversationId: conversations.id,
              conversationTitle: conversations.title,
              position: sources.startPosition,
            })
            .from(sources)
            .innerJoin(conversations, eq(sources.conversationId, conversations.id))
            .where(
              and(
                inArray(sources.conceptId, ids),
                eq(conversations.knowledgeSpaceId, knowledgeSpaceId),
              ),
            )
            .orderBy(asc(sources.createdAt));
    const sourceByConcept = new Map<string, typeof sourceRows>();
    for (const source of sourceRows)
      if (source.conceptId !== null)
        sourceByConcept.set(source.conceptId, [
          ...(sourceByConcept.get(source.conceptId) ?? []),
          source,
        ]);
    const coverage = placements.map((concept) => {
      const items = sourceByConcept.get(concept.id) ?? [];
      const first = items[0]?.createdAt ?? new Date(0);
      return {
        conceptId: concept.id,
        conceptName: concept.name,
        sourceCount: items.length,
        firstSeenAt: first,
        lastSeenAt: items.at(-1)?.createdAt ?? first,
      };
    });
    const multiSourceConceptCount = coverage.filter((item) => item.sourceCount >= 2).length;
    const gaps = coverage
      .filter((item) => item.sourceCount <= 1)
      .map((item) => ({
        conceptId: item.conceptId,
        conceptName: item.conceptName,
        sourceCount: item.sourceCount,
        explanation: "This concept currently has one source, so its coverage is limited.",
      }));
    const recommendations = gaps
      .slice(0, 5)
      .map((item) => ({
        conceptId: item.conceptId,
        conceptName: item.conceptName,
        action: `Revisit ${item.conceptName} with another example or source.`,
        reason:
          "A second independent source would improve coverage; this is a recommendation, not a historical fact.",
      }));
    const names = new Map(placements.map((concept) => [concept.id, concept.name]));
    return {
      progress: {
        conceptCount: coverage.length,
        multiSourceConceptCount,
        sourceCoveragePercent:
          coverage.length === 0 ? 0 : Math.round((multiSourceConceptCount / coverage.length) * 100),
        note: "Coverage measures how often concepts appear in your imported sources. It does not measure mastery.",
      },
      coverage,
      timeline: sourceRows
        .flatMap((source) =>
          source.conceptId === null
            ? []
            : [
                {
                  occurredAt: source.createdAt,
                  conceptName: names.get(source.conceptId) ?? "Concept",
                  conversationId: source.conversationId,
                  conversationTitle: source.conversationTitle,
                  position: source.position,
                },
              ],
        )
        .slice(-40)
        .reverse(),
      gaps,
      recommendations,
    };
  }
}
