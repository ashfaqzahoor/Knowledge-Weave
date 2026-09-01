import type { ApiServices } from "./services.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "./create-app.js";

const apps: Awaited<ReturnType<typeof createApp>>[] = [];
const ownerId = "c5ae613c-2585-4763-b5a8-39bcf95bcaa2";
const spaceId = "d223eae7-9d08-49aa-a7bc-0c2617ef9a98";
const conversationId = "7d6a360c-c7d7-43fc-a92c-ad0e4ee34645";

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function services(overrides: Partial<ApiServices>): ApiServices {
  return {
    auth: {
      findActiveSession: () =>
        Promise.resolve({
          sessionId: "3ace8ea7-7151-4941-a3a2-6788560193f7",
          user: { id: ownerId, email: "owner@example.com", displayName: null },
          expiresAt: new Date(Date.now() + 60_000),
        }),
    },
    ...overrides,
  } as unknown as ApiServices;
}

async function appFor(overrides: Partial<ApiServices>) {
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
    services: services(overrides),
  });
  apps.push(app);
  return app;
}

describe("knowledge search routes", () => {
  it("validates and forwards hybrid search filters", async () => {
    const search = vi.fn(() =>
      Promise.resolve({
        workspaceId: "0ea0c474-f4bc-4fb5-af41-9181e9413370",
        records: [
          {
            id: "concept-id",
            kind: "CONCEPT" as const,
            title: "JWT",
            excerpt: "Signed access tokens",
            knowledgeSpaceId: spaceId,
            knowledgeSpaceName: "Backend Engineering",
            score: 0.91,
            matchType: "HYBRID" as const,
            conceptId: "concept-id",
          },
        ],
      }),
    );
    const app = await appFor({ search: { search } as unknown as ApiServices["search"] });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/search`,
      headers: {
        cookie: "knowledge_weave_session=test-token",
        origin: "http://localhost:5173",
      },
      payload: {
        q: "signed tokens",
        mode: "HYBRID",
        scope: "WORKSPACE",
        kind: "CONCEPT",
        provider: "CHATGPT",
        conversationId,
        limit: 12,
      },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ results: unknown[] }>().results).toHaveLength(1);
    expect(search).toHaveBeenCalledWith(ownerId, {
      knowledgeSpaceId: spaceId,
      query: "signed tokens",
      mode: "HYBRID",
      scope: "WORKSPACE",
      kind: "CONCEPT",
      provider: "CHATGPT",
      conversationId,
      limit: 12,
    });
  });

  it("lists owned conversation sources for the selected scope and provider", async () => {
    const listSources = vi.fn(() =>
      Promise.resolve([
        {
          id: conversationId,
          title: "Authentication deep dive",
          provider: "CLAUDE" as const,
          knowledgeSpaceId: spaceId,
          knowledgeSpaceName: "Backend Engineering",
        },
      ]),
    );
    const app = await appFor({
      search: { listSources } as unknown as ApiServices["search"],
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/knowledge-spaces/${spaceId}/search/sources?scope=SPACE&provider=CLAUDE`,
      headers: { cookie: "knowledge_weave_session=test-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(listSources).toHaveBeenCalledWith(ownerId, {
      knowledgeSpaceId: spaceId,
      scope: "SPACE",
      provider: "CLAUDE",
    });
  });

  it("returns focused source-message context for a search result", async () => {
    const conversationDetail = vi.fn(() =>
      Promise.resolve({
        id: conversationId,
        provider: "CHATGPT" as const,
        externalId: "provider-conversation-42",
        title: "Secure API authentication",
        sourceUrl: "https://chatgpt.com/share/example",
        messageCount: 30,
        knowledgeSpaceId: spaceId,
        messages: [
          { id: "message-id", position: 14, role: "ASSISTANT" as const, content: "Use JWT." },
        ],
      }),
    );
    const app = await appFor({
      knowledge: { conversationDetail } as unknown as ApiServices["knowledge"],
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/knowledge-spaces/${spaceId}/conversations/${conversationId}?position=14&context=4`,
      headers: { cookie: "knowledge_weave_session=test-token" },
    });

    expect(response.statusCode).toBe(200);
    expect(response.json<{ focusPosition: number }>().focusPosition).toBe(14);
    expect(conversationDetail).toHaveBeenCalledWith(ownerId, spaceId, conversationId, 14, 4);
  });

  it("rejects one-character searches before querying storage", async () => {
    const search = vi.fn();
    const app = await appFor({ search: { search } as unknown as ApiServices["search"] });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/search`,
      headers: {
        cookie: "knowledge_weave_session=test-token",
        origin: "http://localhost:5173",
      },
      payload: { q: "x" },
    });

    expect(response.statusCode).toBe(400);
    expect(search).not.toHaveBeenCalled();
  });
});
