import { afterEach, describe, expect, it } from "vitest";

import { createApp } from "./create-app.js";

const apps: Awaited<ReturnType<typeof createApp>>[] = [];

afterEach(async () => {
  await Promise.all(apps.splice(0).map(async (app) => app.close()));
});

describe("health endpoint", () => {
  it("reports that the service is healthy", async () => {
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
    });
    apps.push(app);

    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({
      service: "conversation-knowledge-api",
      status: "ok",
    });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
  });
});
