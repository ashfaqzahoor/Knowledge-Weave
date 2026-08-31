import { describe, expect, it } from "vitest";

import {
  planIncrementalImport,
  type IncomingConversationCheckpoint,
  type StoredConversationCheckpoint,
} from "./incremental-import.js";

const incoming = (
  count: number,
  hashes: Readonly<Record<number, string>> = {},
): IncomingConversationCheckpoint => ({
  provider: "CHATGPT",
  externalId: "shared-conversation",
  contentHash: `conversation-${count}-${Object.values(hashes).join("-")}`,
  messages: Array.from({ length: count }, (_, position) => ({
    position,
    contentHash: hashes[position] ?? `hash-${position}`,
  })),
});

const stored = (
  count: number,
  hashes: Readonly<Record<number, string>> = {},
): StoredConversationCheckpoint => ({
  id: "9fd3fe44-494c-4576-b953-fc1d6d50da7a",
  ...incoming(count, hashes),
});

describe("planIncrementalImport", () => {
  it("marks every message as new on the first import", () => {
    const plan = planIncrementalImport([incoming(100)], []);

    expect(plan).toMatchObject({
      newMessageCount: 100,
      changedMessageCount: 0,
      unchangedMessageCount: 0,
      removedMessageCount: 0,
      processedMessageCount: 100,
    });
  });

  it("processes only the 30 appended messages when 100 messages become 130", () => {
    const plan = planIncrementalImport([incoming(130)], [stored(100)]);

    expect(plan).toMatchObject({
      newMessageCount: 30,
      changedMessageCount: 0,
      unchangedMessageCount: 100,
      removedMessageCount: 0,
      processedMessageCount: 30,
    });
    expect(plan.conversations[0]?.newPositions).toEqual(
      Array.from({ length: 30 }, (_, index) => index + 100),
    );
  });

  it("uses hashes to distinguish changed, unchanged, and removed positions", () => {
    const plan = planIncrementalImport([incoming(3, { 1: "updated" })], [stored(4)]);

    expect(plan).toMatchObject({
      newMessageCount: 0,
      changedMessageCount: 1,
      unchangedMessageCount: 2,
      removedMessageCount: 1,
      processedMessageCount: 1,
    });
    expect(plan.conversations[0]).toMatchObject({
      changedPositions: [1],
      unchangedPositions: [0, 2],
      removedPositions: [3],
    });
  });

  it("does no processing for an identical conversation", () => {
    const checkpoint = stored(12);
    const plan = planIncrementalImport([incoming(12)], [checkpoint]);

    expect(plan).toMatchObject({
      newMessageCount: 0,
      changedMessageCount: 0,
      unchangedMessageCount: 12,
      removedMessageCount: 0,
      processedMessageCount: 0,
    });
  });
});
