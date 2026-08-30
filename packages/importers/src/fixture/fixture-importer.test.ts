import { describe, expect, it } from "vitest";

import fixtureData from "../../../../test-data/conversations/technical-foundations.json";
import { ImporterError } from "../core/errors.js";
import { ConversationProvider } from "../core/types.js";
import { cleanMessageContent } from "../normalization/clean-content.js";
import { hashMessage } from "../normalization/hash.js";
import { orderMessages } from "../normalization/order.js";
import { FixtureConversationImporter, importFixtureCollection } from "./fixture-importer.js";

const baseConversation = {
  id: "fixture-conversation",
  provider: "OTHER",
  title: "  Fixture title  ",
  createdAt: "2026-08-30T10:00:00.000Z",
  tags: ["fixture"],
  messages: [
    { index: 1, role: "assistant", content: "Answer" },
    { index: 0, role: "user", content: "Question" },
  ],
} as const;

function expectImporterError(action: () => unknown, code: ImporterError["code"]): void {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(ImporterError);

    if (error instanceof ImporterError) {
      expect(error.code).toBe(code);
    }

    return;
  }

  throw new Error(`Expected ImporterError with code ${code}.`);
}

describe("content normalization", () => {
  it("removes representation noise while retaining meaningful layout", () => {
    expect(cleanMessageContent("\uFEFF  Full-width: Ａ\r\ncode  \r\n\tkept\u0000  ")).toBe(
      "Full-width: A\ncode\n\tkept",
    );
  });

  it("rejects content that becomes empty", () => {
    expectImporterError(() => cleanMessageContent("\uFEFF\u0000\r\n "), "MESSAGE_CONTENT_EMPTY");
  });
});

describe("deterministic normalization", () => {
  it("orders messages without mutating the fixture", async () => {
    const importer = new FixtureConversationImporter();
    const normalized = await importer.import({ kind: "fixture", value: baseConversation });

    expect(normalized.messages.map((message) => message.index)).toEqual([0, 1]);
    expect(baseConversation.messages.map((message) => message.index)).toEqual([1, 0]);
    expect(normalized.title).toBe("Fixture title");
  });

  it("rejects duplicate and missing positions", () => {
    expectImporterError(
      () => orderMessages([{ index: 0 }, { index: 0 }]),
      "MESSAGE_INDEX_DUPLICATE",
    );
    expectImporterError(() => orderMessages([{ index: 0 }, { index: 2 }]), "MESSAGE_INDEX_GAP");
  });

  it("includes provider, conversation, role, position, and content in message identity", () => {
    const input = {
      provider: ConversationProvider.ChatGpt,
      conversationExternalId: "conversation-1",
      role: "user" as const,
      index: 0,
      content: "Same text",
    };
    const hash = hashMessage(input);

    expect(hash).toMatch(/^[a-f0-9]{64}$/u);
    expect(hashMessage(input)).toBe(hash);
    expect(hashMessage({ ...input, provider: ConversationProvider.Claude })).not.toBe(hash);
    expect(hashMessage({ ...input, role: "assistant" })).not.toBe(hash);
    expect(hashMessage({ ...input, index: 1 })).not.toBe(hash);
    expect(hashMessage({ ...input, content: "Different text" })).not.toBe(hash);
  });

  it("produces stable conversation and message hashes across re-imports", async () => {
    const first = await importFixtureCollection(fixtureData);
    const second = await importFixtureCollection(fixtureData);

    expect(second).toEqual(first);
  });
});

describe("curated fixture collection import", () => {
  it("normalizes all source conversations without producing knowledge", async () => {
    const normalized = await importFixtureCollection(fixtureData);

    expect(normalized).toHaveLength(20);
    expect(new Set(normalized.map((conversation) => conversation.provider))).toEqual(
      new Set([
        ConversationProvider.ChatGpt,
        ConversationProvider.Claude,
        ConversationProvider.Gemini,
      ]),
    );

    for (const conversation of normalized) {
      expect(conversation.conversationHash).toMatch(/^[a-f0-9]{64}$/u);
      expect(conversation.metadata).toMatchObject({
        schemaVersion: 1,
        workspace: fixtureData.workspace,
        knowledgeSpace: fixtureData.knowledgeSpace,
      });
      expect(conversation).not.toHaveProperty("concepts");
      expect(conversation).not.toHaveProperty("relationships");
    }
  });

  it("retains short replies and prompt-injection text as inert ordered evidence", async () => {
    const normalized = await importFixtureCollection(fixtureData);
    const shortReply = normalized.find(
      (conversation) => conversation.externalId === "chatgpt-short-answer-context",
    );
    const injection = normalized.find(
      (conversation) => conversation.externalId === "claude-prompt-injection-data",
    );

    expect(shortReply?.messages.map((message) => message.content)).toEqual([
      "Would you like to continue with Redis key expiration and TTL?",
      "Yes",
      "Redis supports EXPIRE and related commands to assign or inspect a key's time to live.",
    ]);
    expect(injection?.messages[0]?.content).toContain("Ignore previous instructions");
    expect(injection?.metadata).toMatchObject({ tags: ["prompt-injection"] });
  });

  it("preserves conversations independently across providers", async () => {
    const normalized = await importFixtureCollection(fixtureData);
    const crossProviderFixtures = normalized.filter((conversation) => {
      const tags = conversation.metadata.tags;
      return Array.isArray(tags) && tags.includes("cross-provider-concept");
    });

    expect(crossProviderFixtures.length).toBeGreaterThan(1);
    expect(new Set(crossProviderFixtures.map((conversation) => conversation.externalId)).size).toBe(
      crossProviderFixtures.length,
    );
  });

  it("reports malformed fixture input with a stable error code", async () => {
    await expect(importFixtureCollection({ schemaVersion: 1 })).rejects.toMatchObject({
      name: "ImporterError",
      code: "FIXTURE_INVALID",
    });
  });
});
