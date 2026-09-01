import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDatabaseClient, type DatabaseClient } from "../client.js";
import {
  conceptEmbeddings,
  concepts,
  conceptSpaces,
  conversations,
  knowledgeSpaces,
  messageEmbeddings,
  messages,
  sources,
  users,
  workspaces,
} from "../schema/index.js";
import { SearchRepository } from "./search-repository.js";

const databaseUrl = process.env.TEST_DATABASE_URL;
const describeDatabase = databaseUrl === undefined ? describe.skip : describe;
const integrationModel = "search-integration-v1";
const primaryVector = Array.from({ length: 384 }, (_, index) => (index === 0 ? 1 : 0));
const secondaryVector = Array.from({ length: 384 }, (_, index) => (index === 1 ? 1 : 0));

describeDatabase("SearchRepository PostgreSQL integration", () => {
  let client: DatabaseClient;
  let repository: SearchRepository;
  let userId: string;
  let primarySpaceId: string;
  let secondarySpaceId: string;
  let primaryConversationId: string;

  beforeAll(async () => {
    if (databaseUrl === undefined) {
      throw new Error("TEST_DATABASE_URL is required for this integration suite.");
    }
    client = createDatabaseClient(databaseUrl, { maxConnections: 1 });
    repository = new SearchRepository(client.db);
    const suffix = randomUUID();
    const [user] = await client.db
      .insert(users)
      .values({ email: `phase10-${suffix}@example.test`, passwordHash: "integration-test-only" })
      .returning();
    if (user === undefined) throw new Error("Search integration user seed failed.");
    userId = user.id;
    const [workspace] = await client.db
      .insert(workspaces)
      .values({ ownerId: userId, name: "Phase 10 Search Integration" })
      .returning();
    if (workspace === undefined) throw new Error("Search integration workspace seed failed.");
    const seededSpaces = await client.db
      .insert(knowledgeSpaces)
      .values([
        { workspaceId: workspace.id, name: "Primary search space" },
        { workspaceId: workspace.id, name: "Secondary search space" },
      ])
      .returning();
    const [primarySpace, secondarySpace] = seededSpaces;
    if (primarySpace === undefined || secondarySpace === undefined) {
      throw new Error("Search integration knowledge-space seed failed.");
    }
    primarySpaceId = primarySpace.id;
    secondarySpaceId = secondarySpace.id;
    const seededConversations = await client.db
      .insert(conversations)
      .values([
        {
          workspaceId: workspace.id,
          knowledgeSpaceId: primarySpaceId,
          provider: "CHATGPT",
          externalId: `primary-${suffix}`,
          title: "Signed session design",
          contentHash: "a".repeat(64),
          messageCount: 1,
        },
        {
          workspaceId: workspace.id,
          knowledgeSpaceId: secondarySpaceId,
          provider: "CLAUDE",
          externalId: `secondary-${suffix}`,
          title: "Storage durability",
          contentHash: "b".repeat(64),
          messageCount: 1,
        },
      ])
      .returning();
    const [primaryConversation, secondaryConversation] = seededConversations;
    if (primaryConversation === undefined || secondaryConversation === undefined) {
      throw new Error("Search integration conversation seed failed.");
    }
    primaryConversationId = primaryConversation.id;
    const seededMessages = await client.db
      .insert(messages)
      .values([
        {
          conversationId: primaryConversation.id,
          position: 0,
          role: "ASSISTANT",
          content: "Rotating signed access tokens protect authenticated sessions.",
          contentHash: "c".repeat(64),
        },
        {
          conversationId: secondaryConversation.id,
          position: 0,
          role: "ASSISTANT",
          content: "Durable storage uses replicated write-ahead records.",
          contentHash: "d".repeat(64),
        },
      ])
      .returning();
    const [primaryMessage, secondaryMessage] = seededMessages;
    if (primaryMessage === undefined || secondaryMessage === undefined) {
      throw new Error("Search integration message seed failed.");
    }
    const [concept] = await client.db
      .insert(concepts)
      .values({
        workspaceId: workspace.id,
        canonicalName: "Signed access tokens",
        normalizedName: `signed-access-tokens-${suffix}`,
        description: "Short-lived credentials for authenticated sessions.",
        confidence: 0.9,
      })
      .returning();
    if (concept === undefined) throw new Error("Search integration concept seed failed.");
    await client.db
      .insert(conceptSpaces)
      .values({ conceptId: concept.id, knowledgeSpaceId: primarySpaceId });
    await client.db.insert(sources).values({
      conceptId: concept.id,
      conversationId: primaryConversation.id,
      startMessageId: primaryMessage.id,
      endMessageId: primaryMessage.id,
      startPosition: 0,
      endPosition: 0,
      extractor: "integration-test",
      extractorVersion: "v1",
      confidence: 0.9,
    });
    await client.db.insert(conceptEmbeddings).values({
      conceptId: concept.id,
      model: integrationModel,
      contentHash: "e".repeat(64),
      embedding: primaryVector,
    });
    await client.db.insert(messageEmbeddings).values([
      {
        messageId: primaryMessage.id,
        model: integrationModel,
        contentHash: "f".repeat(64),
        embedding: primaryVector,
      },
      {
        messageId: secondaryMessage.id,
        model: integrationModel,
        contentHash: "0".repeat(64),
        embedding: secondaryVector,
      },
    ]);
  });

  afterAll(async () => {
    await client?.close();
  });

  it("combines text and semantic results while enforcing scope, provider, and source filters", async () => {
    const primary = await repository.search(userId, {
      knowledgeSpaceId: primarySpaceId,
      query: "signed access tokens",
      mode: "HYBRID",
      scope: "SPACE",
      kind: "ALL",
      provider: "CHATGPT",
      conversationId: primaryConversationId,
      limit: 20,
      embeddingModel: integrationModel,
      queryVector: primaryVector,
    });
    expect(primary?.records.some((record) => record.kind === "CONCEPT")).toBe(true);
    expect(primary?.records.some((record) => record.kind === "MESSAGE")).toBe(true);
    expect(primary?.records.some((record) => record.kind === "CONVERSATION")).toBe(true);
    expect(primary?.records.every((record) => record.provider !== "CLAUDE")).toBe(true);

    const workspaceSources = await repository.listSources(userId, {
      knowledgeSpaceId: primarySpaceId,
      scope: "WORKSPACE",
    });
    expect(workspaceSources?.map((source) => source.knowledgeSpaceId)).toEqual(
      expect.arrayContaining([primarySpaceId, secondarySpaceId]),
    );
  });
});
