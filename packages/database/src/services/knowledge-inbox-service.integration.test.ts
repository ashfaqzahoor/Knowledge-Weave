import { and, eq, or } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseClient, type DatabaseClient } from "../client.js";
import {
  claims,
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  conversations,
  knowledgeSuggestions,
  knowledgeSpaces,
  notes,
  relationships,
  revisions,
  sources,
  tasks,
  users,
  workspaces,
} from "../schema/index.js";
import { KnowledgeInboxService } from "./knowledge-inbox-service.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;

describeDatabase("KnowledgeInboxService PostgreSQL integration", () => {
  let client: DatabaseClient;
  let service: KnowledgeInboxService;
  let userId: string;
  let workspaceId: string;
  let knowledgeSpaceId: string;
  let conceptA: string;
  let conceptB: string;
  let conceptC: string;
  let mergeSource: string;

  beforeAll(async () => {
    if (databaseUrl === undefined) {
      throw new Error("TEST_DATABASE_URL is required for this integration suite.");
    }
    client = createDatabaseClient(databaseUrl, { maxConnections: 1 });
    service = new KnowledgeInboxService(client.db);

    const [user] = await client.db
      .insert(users)
      .values({ email: "phase5@example.test", passwordHash: "integration-test-only" })
      .returning();
    if (user === undefined) throw new Error("User seed failed.");
    userId = user.id;
    const [workspace] = await client.db
      .insert(workspaces)
      .values({ ownerId: userId, name: "Phase 5 Integration" })
      .returning();
    if (workspace === undefined) throw new Error("Workspace seed failed.");
    workspaceId = workspace.id;
    const [space] = await client.db
      .insert(knowledgeSpaces)
      .values({ workspaceId, name: "Generated Test Space" })
      .returning();
    if (space === undefined) throw new Error("Knowledge-space seed failed.");
    knowledgeSpaceId = space.id;

    const seededConcepts = await client.db
      .insert(concepts)
      .values(
        ["Concept A", "Concept B", "Concept C", "Merge Source"].map((canonicalName) => ({
          workspaceId,
          canonicalName,
          normalizedName: canonicalName.toLowerCase(),
          confidence: 0.8,
        })),
      )
      .returning();
    [conceptA, conceptB, conceptC, mergeSource] = seededConcepts.map((concept) => concept.id) as [
      string,
      string,
      string,
      string,
    ];
  });

  afterAll(async () => {
    await client?.close();
  });

  it("persists idempotent reviews, corrections, moves, merges, and revisions atomically", async () => {
    const relationshipDraft = {
      knowledgeSpaceId,
      deduplicationKey: "relationship:a:b:v1",
      type: "NEW_RELATIONSHIP" as const,
      subjectConceptId: conceptA,
      candidateConceptId: conceptB,
      confidence: 0.78,
      rationale: "Shared source evidence supports a relationship.",
      payload: { relationshipType: "RELATED_TO" },
    };
    const first = await service.create(relationshipDraft);
    const repeated = await service.create(relationshipDraft);
    expect(repeated.id).toBe(first.id);

    await service.review({
      ownerId: userId,
      userId,
      suggestionId: first.id,
      decision: "ACCEPTED",
      candidateConceptId: conceptC,
      reason: "Corrected the relationship target during review.",
    });
    const [acceptedRelationship] = await client.db
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.sourceConceptId, conceptA),
          eq(relationships.targetConceptId, conceptC),
          eq(relationships.relationshipType, "RELATED_TO"),
        ),
      );
    expect(acceptedRelationship?.status).toBe("ACCEPTED");

    await client.db.insert(relationships).values({
      knowledgeSpaceId,
      sourceConceptId: conceptA,
      targetConceptId: conceptB,
      relationshipType: "PART_OF",
      confidence: 1,
      createdBy: "USER",
      createdByUserId: userId,
      status: "ACCEPTED",
    });
    const move = await service.create({
      knowledgeSpaceId,
      deduplicationKey: "move:a:c:v1",
      type: "MOVE_CONCEPT",
      subjectConceptId: conceptA,
      candidateConceptId: conceptC,
      confidence: 0.81,
      rationale: "The proposed parent has stronger evidence.",
      payload: { relationshipType: "PART_OF" },
    });
    await service.review({
      ownerId: userId,
      userId,
      suggestionId: move.id,
      decision: "ACCEPTED",
    });
    const parentEdges = await client.db
      .select()
      .from(relationships)
      .where(
        and(
          eq(relationships.sourceConceptId, conceptA),
          eq(relationships.relationshipType, "PART_OF"),
        ),
      );
    expect(parentEdges.find((edge) => edge.targetConceptId === conceptB)?.status).toBe("REJECTED");
    expect(parentEdges.find((edge) => edge.targetConceptId === conceptC)?.status).toBe("ACCEPTED");

    const [conversation] = await client.db
      .insert(conversations)
      .values({
        workspaceId,
        knowledgeSpaceId,
        provider: "OTHER",
        contentHash: "a".repeat(64),
      })
      .returning();
    if (conversation === undefined) throw new Error("Conversation seed failed.");
    await client.db.insert(conceptSpaces).values({ conceptId: mergeSource, knowledgeSpaceId });
    await client.db.insert(sources).values({
      conceptId: mergeSource,
      conversationId: conversation.id,
      startPosition: 0,
      endPosition: 0,
      extractor: "integration-test",
      extractorVersion: "1",
      confidence: 0.9,
    });
    await client.db.insert(claims).values({
      conceptId: mergeSource,
      statement: "Source-backed test claim.",
      normalizedStatement: "source backed test claim",
      confidence: 0.9,
    });
    await client.db.insert(notes).values({
      knowledgeSpaceId,
      authorId: userId,
      conceptId: mergeSource,
      body: "Keep this user note attached after merging.",
    });
    await client.db.insert(tasks).values({
      knowledgeSpaceId,
      ownerId: userId,
      conceptId: mergeSource,
      title: "Keep this task attached",
    });
    await client.db.insert(relationships).values({
      knowledgeSpaceId,
      sourceConceptId: mergeSource,
      targetConceptId: conceptA,
      relationshipType: "RELATED_TO",
      confidence: 0.7,
      createdBy: "SYSTEM",
      status: "PROPOSED",
    });
    const vector = Array.from({ length: 384 }, () => 1 / Math.sqrt(384));
    await client.db.insert(conceptEmbeddings).values([
      {
        conceptId: mergeSource,
        model: "integration-test",
        contentHash: "b".repeat(64),
        embedding: vector,
      },
      {
        conceptId: conceptC,
        model: "integration-test",
        contentHash: "c".repeat(64),
        embedding: vector,
      },
    ]);
    const redundant = await service.create({
      knowledgeSpaceId,
      deduplicationKey: "relationship:merge-source:c:v1",
      type: "NEW_RELATIONSHIP",
      subjectConceptId: mergeSource,
      candidateConceptId: conceptC,
      confidence: 0.7,
      rationale: "This becomes self-referential after the merge.",
    });
    const merge = await service.create({
      knowledgeSpaceId,
      deduplicationKey: "merge:source:c:v1",
      type: "MERGE_CONCEPT",
      subjectConceptId: mergeSource,
      candidateConceptId: conceptC,
      confidence: 0.88,
      rationale: "Multiple signals indicate a duplicate.",
    });
    await service.review({
      ownerId: userId,
      userId,
      suggestionId: merge.id,
      decision: "ACCEPTED",
    });

    const [mergedConcept] = await client.db
      .select()
      .from(concepts)
      .where(eq(concepts.id, mergeSource));
    expect(mergedConcept).toMatchObject({ status: "MERGED", mergedIntoId: conceptC });
    expect(
      await client.db.select().from(sources).where(eq(sources.conceptId, conceptC)),
    ).toHaveLength(1);
    expect(
      await client.db.select().from(claims).where(eq(claims.conceptId, conceptC)),
    ).toHaveLength(1);
    expect(await client.db.select().from(notes).where(eq(notes.conceptId, conceptC))).toHaveLength(
      1,
    );
    expect(await client.db.select().from(tasks).where(eq(tasks.conceptId, conceptC))).toHaveLength(
      1,
    );
    expect(
      await client.db
        .select()
        .from(relationships)
        .where(
          or(
            eq(relationships.sourceConceptId, mergeSource),
            eq(relationships.targetConceptId, mergeSource),
          ),
        ),
    ).toHaveLength(0);
    expect(
      await client.db
        .select()
        .from(conceptEmbeddings)
        .where(
          or(
            eq(conceptEmbeddings.conceptId, mergeSource),
            eq(conceptEmbeddings.conceptId, conceptC),
          ),
        ),
    ).toHaveLength(0);
    const [ignoredRedundant] = await client.db
      .select()
      .from(knowledgeSuggestions)
      .where(eq(knowledgeSuggestions.id, redundant.id));
    expect(ignoredRedundant?.status).toBe("IGNORED");

    const audit = await client.db
      .select()
      .from(revisions)
      .where(eq(revisions.workspaceId, workspaceId));
    expect(audit.filter((revision) => revision.action === "CREATED")).toHaveLength(4);
    expect(
      audit.some((revision) => revision.action === "MOVED" && revision.entityId === conceptA),
    ).toBe(true);
    expect(
      audit.some((revision) => revision.action === "MERGED" && revision.entityId === mergeSource),
    ).toBe(true);
    expect(audit.some((revision) => revision.entityId === redundant.id)).toBe(true);
  });
});
