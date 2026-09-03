import type { DecisionView, QueryDecisionsResponseView } from "@conversation-knowledge/shared";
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

describe("decision memory routes", () => {
  it("lists decisions recorded for a knowledge space", async () => {
    const listDecisions = vi.fn(() =>
      Promise.resolve([
        {
          id: "dec-1",
          knowledgeSpaceId: spaceId,
          conceptId: "concept-1",
          conceptName: "PostgreSQL",
          title: "Use PostgreSQL as primary data store",
          rationale: ["Relational model", "Transactions"],
          alternatives: ["MongoDB"],
          confidence: 0.88,
          conversationId: "conv-1",
          conversationTitle: "Architecture Chat",
          provider: "CHATGPT" as const,
          messagePosition: 1,
          status: "RECORDED",
          createdAt: new Date().toISOString(),
        },
      ]),
    );

    const app = await appFor({
      decisions: { listDecisions } as unknown as ApiServices["decisions"],
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/knowledge-spaces/${spaceId}/decisions`,
      headers: {
        cookie: "knowledge_weave_session=test-session",
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<DecisionView[]>();
    expect(body).toHaveLength(1);
    expect(body[0]?.title).toBe("Use PostgreSQL as primary data store");
    expect(body[0]?.alternatives).toEqual(["MongoDB"]);
    expect(listDecisions).toHaveBeenCalledWith(ownerId, spaceId);
  });

  it("queries decisions answering 'Why did I choose X?'", async () => {
    const queryDecisions = vi.fn(() =>
      Promise.resolve({
        query: "Why did I choose PostgreSQL?",
        answer: "You decided to Use PostgreSQL as primary data store (over MongoDB). Reasons: Relational model; Transactions.",
        decisions: [
          {
            id: "dec-1",
            knowledgeSpaceId: spaceId,
            conceptName: "PostgreSQL",
            title: "Use PostgreSQL as primary data store",
            rationale: ["Relational model", "Transactions"],
            alternatives: ["MongoDB"],
            confidence: 0.88,
            conversationId: "conv-1",
            conversationTitle: "Architecture Chat",
            provider: "CHATGPT" as const,
            messagePosition: 1,
            status: "RECORDED",
            createdAt: new Date().toISOString(),
          },
        ],
      }),
    );

    const app = await appFor({
      decisions: { queryDecisions } as unknown as ApiServices["decisions"],
    });

    const response = await app.inject({
      method: "POST",
      url: `/api/v1/knowledge-spaces/${spaceId}/decisions/query`,
      headers: {
        cookie: "knowledge_weave_session=test-session",
        origin: "http://localhost:5173",
      },
      payload: { query: "Why did I choose PostgreSQL?" },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<QueryDecisionsResponseView>();
    expect(body.query).toBe("Why did I choose PostgreSQL?");
    expect(body.answer).toContain("You decided to Use PostgreSQL");
    expect(body.decisions).toHaveLength(1);
    expect(queryDecisions).toHaveBeenCalledWith(ownerId, {
      spaceId,
      query: "Why did I choose PostgreSQL?",
      limit: 10,
    });
  });

  it("rejects unauthenticated requests", async () => {
    const app = await appFor({
      auth: { findActiveSession: () => Promise.resolve(undefined) } as unknown as ApiServices["auth"],
    });

    const response = await app.inject({
      method: "GET",
      url: `/api/v1/knowledge-spaces/${spaceId}/decisions`,
    });

    expect(response.statusCode).toBe(401);
  });
});
