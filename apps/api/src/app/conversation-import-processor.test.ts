import type {
  ImportJob,
  ImportRepository,
  IncrementalImportPlan,
  PersistProcessedImportInput,
} from "@conversation-knowledge/database";
import {
  ConversationProvider,
  type NormalizedConversation,
} from "@conversation-knowledge/importers";
import { describe, expect, it, vi } from "vitest";

import { ConversationImportProcessor } from "./conversation-import-processor.js";

function job(status: ImportJob["status"], processedMessageCount: number): ImportJob {
  const now = new Date();
  return {
    id: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
    workspaceId: "0ea0c474-f4bc-4fb5-af41-9181e9413370",
    knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
    conversationId: "7d6a360c-c7d7-43fc-a92c-ad0e4ee34645",
    kind: "URL",
    provider: "CHATGPT",
    status,
    idempotencyKey: "incremental-key",
    sourceLabel: "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
    messageCount: 6,
    processedMessageCount,
    errorCode: null,
    errorMessage: null,
    startedAt: now,
    completedAt: status === "ANALYZING" ? null : now,
    createdAt: now,
    updatedAt: now,
  };
}

const conversation: NormalizedConversation = {
  provider: ConversationProvider.ChatGpt,
  externalId: "provider-conversation-42",
  title: "Updated backend design",
  sourceUrl: "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc",
  conversationHash: "conversation-hash-new",
  metadata: {},
  messages: [
    [0, "user", "Explain an unrelated opening topic.", "hash-0"],
    [1, "assistant", "This opening answer remains unchanged.", "hash-1"],
    [2, "user", "How should JWT authentication work?", "hash-2"],
    [3, "assistant", "Use signed short-lived access tokens.", "hash-3"],
    [4, "user", "Where should Redis cache authorization?", "hash-4-updated"],
    [5, "assistant", "Cache bounded authorization lookups with a safe TTL.", "hash-5-new"],
  ].map(([index, role, content, contentHash]) => ({
    index: index as number,
    role: role as "user" | "assistant",
    content: content as string,
    contentHash: contentHash as string,
    metadata: {},
  })),
};

const plan: IncrementalImportPlan = {
  conversations: [
    {
      provider: "CHATGPT",
      externalId: conversation.externalId,
      previousContentHash: "conversation-hash-old",
      newPositions: [5],
      changedPositions: [4],
      unchangedPositions: [0, 1, 2, 3],
      removedPositions: [],
    },
  ],
  newMessageCount: 1,
  changedMessageCount: 1,
  unchangedMessageCount: 4,
  removedMessageCount: 0,
  processedMessageCount: 2,
};

describe("ConversationImportProcessor incremental updates", () => {
  it("embeds and processes only new or changed messages", async () => {
    let persisted: PersistProcessedImportInput | undefined;
    const repository = {
      planIncremental: vi.fn(() => Promise.resolve(plan)),
      listActiveClaims: vi.fn(() => Promise.resolve([])),
      start: vi.fn(() => Promise.resolve({ job: job("ANALYZING", 0), reused: false })),
      persistProcessed: vi.fn((input: PersistProcessedImportInput) => {
        persisted = input;
        return Promise.resolve({
          job: job("COMPLETED", 2),
          conversationCount: 1,
          conceptCount: input.concepts.length,
          claimCount: input.claims.length,
          conflictCount: input.conflicts.length,
          suggestionCount: 0,
        });
      }),
      touchImportedConversations: vi.fn(() => Promise.resolve()),
      fail: vi.fn(() => Promise.resolve()),
    } as unknown as ImportRepository;

    const result = await new ConversationImportProcessor(repository).process({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      kind: "URL",
      idempotencyKey: "content-key",
      sourceLabel: conversation.sourceUrl ?? "shared conversation",
      provider: conversation.provider,
      conversations: [conversation],
    });

    expect(result).toMatchObject({
      processedMessageCount: 2,
      newMessageCount: 1,
      changedMessageCount: 1,
      unchangedMessageCount: 4,
      removedMessageCount: 0,
    });
    if (persisted === undefined) throw new Error("Incremental import was not persisted.");
    expect(persisted.plan).toEqual(plan);
    expect(
      persisted.conversations[0]?.messages.map((message) => message.embedding?.length),
    ).toEqual([undefined, undefined, undefined, undefined, 384, 384]);
    const messageSources = persisted.concepts
      .flatMap((concept) => concept.sources)
      .filter((source) => source.startPosition !== undefined);
    expect(messageSources.length).toBeGreaterThan(0);
    expect(messageSources.every((source) => (source.startPosition ?? 0) >= 2)).toBe(true);
  });

  it("reuses an in-progress version without duplicating processing or touching stale metadata", async () => {
    const touchImportedConversations = vi.fn(() => Promise.resolve());
    const persistProcessed = vi.fn();
    const repository = {
      planIncremental: vi.fn(() => Promise.resolve(plan)),
      listActiveClaims: vi.fn(() => Promise.resolve([])),
      start: vi.fn(() => Promise.resolve({ job: job("ANALYZING", 0), reused: true })),
      persistProcessed,
      touchImportedConversations,
      fail: vi.fn(() => Promise.resolve()),
    } as unknown as ImportRepository;

    const result = await new ConversationImportProcessor(repository).process({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      kind: "URL",
      idempotencyKey: "content-key",
      sourceLabel: conversation.sourceUrl ?? "shared conversation",
      provider: conversation.provider,
      conversations: [conversation],
    });

    expect(result).toMatchObject({
      reused: true,
      status: "ANALYZING",
      processedMessageCount: 0,
      newMessageCount: 1,
      changedMessageCount: 1,
      unchangedMessageCount: 4,
    });
    expect(persistProcessed).not.toHaveBeenCalled();
    expect(touchImportedConversations).not.toHaveBeenCalled();
  });
});
