import type { User } from "@conversation-knowledge/database";
import { afterEach, describe, expect, it } from "vitest";

import { createApp } from "./create-app.js";
import type { ApiServices } from "./services.js";

const apps: Awaited<ReturnType<typeof createApp>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

function fakeServices(): ApiServices {
  const users = new Map<string, User>();
  const sessions = new Map<string, string>();
  return {
    auth: {
      findUserByEmail: (email: string) => Promise.resolve(users.get(email.toLowerCase())),
      createUser: (input: { email: string; passwordHash: string; displayName?: string }) => {
        const now = new Date();
        const user: User = {
          id: "8a2f3558-4eb8-461a-9cc0-1cd68e12d4b1",
          email: input.email,
          passwordHash: input.passwordHash,
          displayName: input.displayName ?? null,
          createdAt: now,
          updatedAt: now,
        };
        users.set(input.email.toLowerCase(), user);
        return Promise.resolve(user);
      },
      createSession: (input: { userId: string; tokenHash: string }) => {
        sessions.set(input.tokenHash, input.userId);
        return Promise.resolve();
      },
      findActiveSession: (tokenHash: string) => {
        const userId = sessions.get(tokenHash);
        const user = [...users.values()].find((candidate) => candidate.id === userId);
        return Promise.resolve(
          user === undefined
            ? undefined
            : {
                sessionId: "b232c42d-57de-48f3-ae0f-7e35791a4248",
                user: { id: user.id, email: user.email, displayName: user.displayName },
                expiresAt: new Date(Date.now() + 60_000),
              },
        );
      },
      revokeSession: (tokenHash: string) => {
        sessions.delete(tokenHash);
        return Promise.resolve();
      },
      deleteExpiredSessions: () => Promise.resolve(0),
    },
  } as unknown as ApiServices;
}

async function testApp() {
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
    services: fakeServices(),
  });
  apps.push(app);
  return app;
}

describe("authentication routes", () => {
  it("registers a user, issues a protected cookie, and resolves the session", async () => {
    const app = await testApp();
    const registration = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      headers: { origin: "http://localhost:5173" },
      payload: {
        displayName: "Asha",
        email: "ASHA@example.com",
        password: "a secure local password",
      },
    });
    expect(registration.statusCode).toBe(201);
    expect(registration.json()).toMatchObject({
      user: { displayName: "Asha", email: "asha@example.com" },
    });
    expect(registration.headers["set-cookie"]).toContain("HttpOnly");

    const current = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { cookie: registration.headers["set-cookie"] },
    });
    expect(current.statusCode).toBe(200);
    expect(current.json<{ user: { email: string } }>().user.email).toBe("asha@example.com");
  });

  it("rejects state-changing API requests without the configured origin", async () => {
    const app = await testApp();
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
    });
    expect(response.statusCode).toBe(403);
    expect(response.json<{ error: { code: string } }>().error.code).toBe("ORIGIN_NOT_ALLOWED");
  });
});
