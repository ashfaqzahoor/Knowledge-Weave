import type { ApiServices } from "./services.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "./create-app.js";

const apps: Awaited<ReturnType<typeof createApp>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("file import route", () => {
  it("accepts an authenticated binary file body and preserves upload metadata", async () => {
    const importFile = vi.fn(() =>
      Promise.resolve({
        jobId: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
        status: "COMPLETED" as const,
        reused: false,
        fileName: "my notes.txt",
        format: "text" as const,
        messageCount: 1,
        processedMessageCount: 1,
        newMessageCount: 1,
        changedMessageCount: 0,
        unchangedMessageCount: 0,
        removedMessageCount: 0,
      }),
    );
    const services = {
      auth: {
        findActiveSession: () =>
          Promise.resolve({
            sessionId: "3ace8ea7-7151-4941-a3a2-6788560193f7",
            user: {
              id: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
              email: "owner@example.com",
              displayName: null,
            },
            expiresAt: new Date(Date.now() + 60_000),
          }),
      },
      imports: { importFile },
    } as unknown as ApiServices;
    const app = await createApp({
      environment: {
        API_HOST: "127.0.0.1",
        API_PORT: 3001,
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
        LOG_LEVEL: "silent",
        NODE_ENV: "test",
        WEB_ORIGIN: "http://localhost:5173",
      },
      logger: false,
      services,
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/knowledge-spaces/d223eae7-9d08-49aa-a7bc-0c2617ef9a98/imports/file",
      headers: {
        origin: "http://localhost:5173",
        cookie: "knowledge_weave_session=test-token",
        "content-type": "application/octet-stream",
        "x-file-name": "my%20notes.txt",
        "x-file-media-type": "text/plain",
        "x-conversation-provider": "CLAUDE",
      },
      payload: Buffer.from("User: Explain imports."),
    });
    expect(response.statusCode).toBe(201);
    expect(response.json<{ fileName: string }>().fileName).toBe("my notes.txt");
    expect(importFile).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: "my notes.txt",
        mediaType: "text/plain",
        provider: "CLAUDE",
      }),
    );
  });
});

describe("shared URL import route", () => {
  it.each([
    ["ChatGPT", "https://chatgpt.com/share/12345678-1234-4234-9234-123456789abc", "CHATGPT"],
    ["Claude", "https://claude.ai/share/79f17c25-7c0a-4efa-8aa1-8d94b47e3651", "CLAUDE"],
    ["Gemini", "https://gemini.google.com/share/2504d5041ca2", "GEMINI"],
  ] as const)("accepts an authenticated %s shared link", async (_, sharedUrl, provider) => {
    const importUrl = vi.fn(() =>
      Promise.resolve({
        jobId: "cb11a5d5-ff16-43a5-b0c3-f6e0666de384",
        status: "COMPLETED" as const,
        reused: false,
        provider,
        sourceUrl: sharedUrl,
        title: "Secure API authentication",
        messageCount: 4,
        processedMessageCount: 4,
        newMessageCount: 4,
        changedMessageCount: 0,
        unchangedMessageCount: 0,
        removedMessageCount: 0,
      }),
    );
    const services = {
      auth: {
        findActiveSession: () =>
          Promise.resolve({
            sessionId: "3ace8ea7-7151-4941-a3a2-6788560193f7",
            user: {
              id: "c5ae613c-2585-4763-b5a8-39bcf95bcaa2",
              email: "owner@example.com",
              displayName: null,
            },
            expiresAt: new Date(Date.now() + 60_000),
          }),
      },
      urlImports: { importUrl },
    } as unknown as ApiServices;
    const app = await createApp({
      environment: {
        API_HOST: "127.0.0.1",
        API_PORT: 3001,
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
        LOG_LEVEL: "silent",
        NODE_ENV: "test",
        WEB_ORIGIN: "http://localhost:5173",
      },
      logger: false,
      services,
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/knowledge-spaces/d223eae7-9d08-49aa-a7bc-0c2617ef9a98/imports/url",
      headers: {
        origin: "http://localhost:5173",
        cookie: "knowledge_weave_session=test-token",
        "content-type": "application/json",
      },
      payload: {
        url: sharedUrl,
      },
    });
    expect(response.statusCode).toBe(201);
    expect(response.json<{ provider: string }>().provider).toBe(provider);
    expect(importUrl).toHaveBeenCalledWith(
      expect.objectContaining({
        knowledgeSpaceId: "d223eae7-9d08-49aa-a7bc-0c2617ef9a98",
        url: sharedUrl,
      }),
    );
  });
});

describe("guest import routes", () => {
  it("analyzes a file without an account session", async () => {
    const importFile = vi.fn(() =>
      Promise.resolve({
        kind: "FILE" as const,
        provider: "OTHER" as const,
        sourceLabel: "guest.txt",
        format: "text" as const,
        messageCount: 1,
        conceptCount: 1,
        suggestionCount: 0,
        analysis: { nodes: [], concepts: [], suggestions: [], messages: [] },
      }),
    );
    const findActiveSession = vi.fn(() => Promise.reject(new Error("Auth should not be called.")));
    const services = {
      auth: { findActiveSession },
      guestImports: { importFile },
    } as unknown as ApiServices;
    const app = await createApp({
      environment: {
        API_HOST: "127.0.0.1",
        API_PORT: 3001,
        DATABASE_URL: "postgresql://test:test@localhost:5432/test",
        LOG_LEVEL: "silent",
        NODE_ENV: "test",
        WEB_ORIGIN: "http://localhost:5173",
      },
      logger: false,
      services,
    });
    apps.push(app);

    const response = await app.inject({
      method: "POST",
      url: "/api/v1/guest/imports/file",
      headers: {
        origin: "http://localhost:5173",
        "content-type": "application/octet-stream",
        "x-file-name": "guest.txt",
        "x-file-media-type": "text/plain",
      },
      payload: Buffer.from("User: Try Knowledge Weave."),
    });

    expect(response.statusCode).toBe(200);
    expect(importFile).toHaveBeenCalledWith(
      expect.objectContaining({ fileName: "guest.txt", mediaType: "text/plain" }),
    );
    expect(findActiveSession).not.toHaveBeenCalled();
  });
});
