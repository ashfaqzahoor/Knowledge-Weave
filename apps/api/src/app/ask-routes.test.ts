import type { AskKnowledgeResponseView } from "@conversation-knowledge/shared";
import type { ApiServices } from "./services.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createApp } from "./create-app.js";

const apps: Awaited<ReturnType<typeof createApp>>[] = [];
const ownerId = "c5ae613c-2585-4763-b5a8-39bcf95bcaa2";
const spaceId = "d223eae7-9d08-49aa-a7bc-0c2617ef9a98";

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

describe("ask my knowledge routes", () => {
  it("answers a question with source-backed synthesis", async () => {
    const ask = vi.fn(() =>
      Promise.resolve({
        question: "What do I know about JWT?",
        answer: "Based on your source conversations, your knowledge base covers JWT.",
        mode: "deterministic" as const,
        coveredConcepts: [
          {
            id: "concept-1",
            name: "JWT",
            description: "JSON Web Tokens",
            sourceCount: 2,
          },
        ],
        sources: [
          {
            conversationId: "conv-1",
            conversationTitle: "Auth Chat",
            provider: "CHATGPT" as const,
            position: 2,
            excerpt: "JWTs are signed tokens",
          },
        ],
        evidenceQuotes: [
          {
            quote: "JWTs are signed tokens",
            conceptName: "JWT",
            conversationId: "conv-1",
            conversationTitle: "Auth Chat",
            position: 2,
          },
        ],
        gaps: [],
      }),
    );

    const app = await appFor({
      ask: { ask } as unknown as ApiServices["ask"],
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/ask`,
      headers: {
        cookie: "knowledge_weave_session=test-session",
        origin: "http://localhost:5173",
      },
      payload: { question: "What do I know about JWT?" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<AskKnowledgeResponseView>();
    expect(body.mode).toBe("deterministic");
    expect(body.question).toBe("What do I know about JWT?");
    expect(body.coveredConcepts).toHaveLength(1);
    expect(body.coveredConcepts[0]?.name).toBe("JWT");
    expect(body.sources).toHaveLength(1);
    expect(body.sources[0]?.conversationTitle).toBe("Auth Chat");
    expect(ask).toHaveBeenCalledWith(ownerId, {
      knowledgeSpaceId: spaceId,
      question: "What do I know about JWT?",
      mode: "HYBRID",
      scope: "SPACE",
      limit: 12,
    });
  });

  it("rejects questions that are too short", async () => {
    const app = await appFor({
      ask: { ask: vi.fn() } as unknown as ApiServices["ask"],
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/ask`,
      headers: {
        cookie: "knowledge_weave_session=test-session",
        origin: "http://localhost:5173",
      },
      payload: { question: "a" },
    });

    expect(response.statusCode).toBe(400);
  });

  it("returns 404 if knowledge space is not found", async () => {
    const app = await appFor({
      ask: { ask: () => Promise.resolve(undefined) } as unknown as ApiServices["ask"],
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/ask`,
      headers: {
        cookie: "knowledge_weave_session=test-session",
        origin: "http://localhost:5173",
      },
      payload: { question: "What is Redis?" },
    });

    expect(response.statusCode).toBe(404);
  });
});
