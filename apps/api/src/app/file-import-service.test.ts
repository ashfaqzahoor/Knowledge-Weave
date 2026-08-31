import type {
  IncomingConversationCheckpoint,
  ImportJob,
  ImportRepository,
  PersistProcessedImportInput,
} from "@conversation-knowledge/database";
import { planIncrementalImport } from "@conversation-knowledge/database";
import { describe, expect, it, vi } from "vitest";

import { FileImportService } from "./file-import-service.js";

function job(status: ImportJob["status"]): ImportJob {
  const now = new Date();
  return {
    id: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
    workspaceId: "0ea0c474-f4bc-4fb5-af41-9181e9413370",
    knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
    conversationId: null,
    kind: "FILE",
    provider: "OTHER",
    status,
    idempotencyKey: "key",
    sourceLabel: "conversation.txt",
    messageCount: 2,
    processedMessageCount: status === "ANALYZING" ? 0 : 2,
    errorCode: null,
    errorMessage: null,
    startedAt: now,
    completedAt: status === "ANALYZING" ? null : now,
    createdAt: now,
    updatedAt: now,
  };
}

function firstImportPlan(conversations: readonly IncomingConversationCheckpoint[]) {
  return planIncrementalImport(conversations, []);
}

function unchangedImportPlan(conversations: readonly IncomingConversationCheckpoint[]) {
  return planIncrementalImport(
    conversations,
    conversations.map((conversation, index) => ({
      id: `stored-conversation-${index}`,
      ...conversation,
    })),
  );
}

describe("FileImportService", () => {
  it("runs normalized text through the engine and prepares source-backed persistence", async () => {
    let persistedInput: PersistProcessedImportInput | undefined;
    const persistProcessed = vi.fn((input: PersistProcessedImportInput) => {
      persistedInput = input;
      return Promise.resolve({
        job: job("REVIEW_REQUIRED"),
        conversationCount: 1,
        conceptCount: 2,
        suggestionCount: 1,
      });
    });
    const repository = {
      planIncremental: vi.fn(
        ({ conversations }: { conversations: readonly IncomingConversationCheckpoint[] }) =>
          Promise.resolve(firstImportPlan(conversations)),
      ),
      start: vi.fn(() => Promise.resolve({ job: job("ANALYZING"), reused: false })),
      persistProcessed,
      touchImportedConversations: vi.fn(() => Promise.resolve()),
      fail: vi.fn(() => Promise.resolve()),
    } as unknown as ImportRepository;
    const service = new FileImportService(repository);
    const result = await service.importFile({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      fileName: "conversation.txt",
      bytes: new TextEncoder().encode(
        "User: Explain JSON Web Tokens and JWT authentication.\nAssistant: JSON Web Tokens support JWT authentication with signed access tokens.",
      ),
    });
    expect(result).toMatchObject({
      status: "REVIEW_REQUIRED",
      messageCount: 2,
      processedMessageCount: 2,
      newMessageCount: 2,
      changedMessageCount: 0,
      unchangedMessageCount: 0,
      removedMessageCount: 0,
      conversationCount: 1,
      suggestionCount: 1,
    });
    if (persistedInput === undefined) throw new Error("Import input was not persisted.");
    expect(persistedInput.conversations[0]?.messages).toHaveLength(2);
    expect(persistedInput.conversations[0]?.messages[0]?.embedding).toHaveLength(384);
    expect(persistedInput.concepts.length).toBeGreaterThan(0);
    expect(persistedInput.concepts.every((concept) => concept.sources.length > 0)).toBe(true);
  });

  it("returns an existing idempotent job without processing the file twice", async () => {
    const persistProcessed = vi.fn();
    const touchImportedConversations = vi.fn(() => Promise.resolve());
    const repository = {
      planIncremental: vi.fn(
        ({ conversations }: { conversations: readonly IncomingConversationCheckpoint[] }) =>
          Promise.resolve(unchangedImportPlan(conversations)),
      ),
      start: vi.fn(() => Promise.resolve({ job: job("COMPLETED"), reused: true })),
      persistProcessed,
      touchImportedConversations,
      fail: vi.fn(),
    } as unknown as ImportRepository;
    const result = await new FileImportService(repository).importFile({
      ownerId: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
      knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
      fileName: "conversation.txt",
      bytes: new TextEncoder().encode("A safe imported conversation."),
    });
    expect(result).toMatchObject({
      reused: true,
      processedMessageCount: 0,
      newMessageCount: 0,
      changedMessageCount: 0,
      unchangedMessageCount: 1,
      removedMessageCount: 0,
    });
    expect(persistProcessed).not.toHaveBeenCalled();
    expect(touchImportedConversations).toHaveBeenCalledOnce();
  });
});
