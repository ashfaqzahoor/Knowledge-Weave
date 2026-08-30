import { describe, expect, it } from "vitest";

import { ImporterError } from "../core/errors.js";
import { ConversationProvider } from "../core/types.js";
import { importConversationFile } from "./file-importer.js";
import { MAX_FILE_BYTES, validateConversationFile } from "./file-security.js";

const bytes = (value: string): Uint8Array => new TextEncoder().encode(value);

describe("secure conversation files", () => {
  it("rejects traversal, unsupported extensions, media mismatches, binaries, and oversized files", () => {
    const cases = [
      () => validateConversationFile({ fileName: "../chat.txt", bytes: bytes("hello") }),
      () => validateConversationFile({ fileName: "chat.exe", bytes: bytes("hello") }),
      () =>
        validateConversationFile({
          fileName: "chat.json",
          mediaType: "application/x-msdownload",
          bytes: bytes("{}"),
        }),
      () => validateConversationFile({ fileName: "chat.txt", bytes: bytes("hello\0world") }),
      () =>
        validateConversationFile({
          fileName: "chat.txt",
          bytes: new Uint8Array(MAX_FILE_BYTES + 1),
        }),
    ];
    for (const run of cases) expect(run).toThrow(ImporterError);
  });

  it("normalizes role-labelled Markdown while retaining order and provider metadata", async () => {
    const result = await importConversationFile({
      fileName: "session.md",
      mediaType: "text/markdown",
      provider: ConversationProvider.Claude,
      bytes: bytes(
        "# Session notes\n\n## User\nExplain sessions.\n\n## Assistant\nSessions retain state.",
      ),
    });
    expect(result.format).toBe("markdown");
    expect(result.conversations[0]).toMatchObject({
      provider: "CLAUDE",
      title: "Session notes",
      messages: [
        { index: 0, role: "user", content: "Explain sessions." },
        { index: 1, role: "assistant", content: "Sessions retain state." },
      ],
    });
  });

  it("recognizes bold Markdown role labels without retaining formatting markers", async () => {
    const result = await importConversationFile({
      fileName: "bold.md",
      bytes: bytes("**User:** Explain cookies.\n\n**Assistant:** Cookies carry state."),
    });
    expect(result.conversations[0]?.messages.map(({ role, content }) => [role, content])).toEqual([
      ["user", "Explain cookies."],
      ["assistant", "Cookies carry state."],
    ]);
  });

  it("imports unlabelled text as one inert user message", async () => {
    const result = await importConversationFile({
      fileName: "notes.txt",
      bytes: bytes("Do not execute this text. It is source material only."),
    });
    expect(result.conversations[0]?.messages).toHaveLength(1);
    expect(result.conversations[0]?.messages[0]?.role).toBe("user");
  });

  it("imports a strict version 1 JSON conversation and rejects arbitrary JSON", async () => {
    const conversation = {
      id: "json-conversation",
      provider: "CHATGPT",
      title: "JSON import",
      tags: [],
      messages: [{ index: 0, role: "user", content: "Explain access tokens." }],
    };
    const result = await importConversationFile({
      fileName: "conversation.json",
      mediaType: "application/json",
      bytes: bytes(JSON.stringify(conversation)),
    });
    expect(result.conversations[0]?.externalId).toBe("json-conversation");
    await expect(
      importConversationFile({ fileName: "bad.json", bytes: bytes('{"anything":true}') }),
    ).rejects.toMatchObject({ code: "JSON_STRUCTURE_INVALID" });
  });
});
