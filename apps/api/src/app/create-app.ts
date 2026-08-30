import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { DomainInvariantError } from "@conversation-knowledge/database";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { ZodError } from "zod";

import type { Environment } from "../config/env.js";
import { registerAuthRoutes } from "../routes/auth.js";
import { registerKnowledgeRoutes } from "../routes/knowledge.js";
import { ApiError } from "./api-error.js";
import type { ApiServices } from "./services.js";

export interface CreateAppOptions {
  environment: Environment;
  logger?: FastifyServerOptions["logger"];
  services?: ApiServices;
}

export async function createApp(options: CreateAppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    bodyLimit: 1_048_576,
    logger: options.logger ?? {
      level: options.environment.LOG_LEVEL,
      redact: {
        paths: [
          "req.headers.authorization",
          "req.headers.cookie",
          "res.headers['set-cookie']",
          "password",
          "token",
        ],
        censor: "[REDACTED]",
      },
    },
  });

  await app.register(helmet);
  await app.register(cors, {
    credentials: true,
    origin: options.environment.WEB_ORIGIN,
  });

  app.addHook("onRequest", (request) => {
    if (
      request.url.startsWith("/api/") &&
      !["GET", "HEAD", "OPTIONS"].includes(request.method) &&
      request.headers.origin !== options.environment.WEB_ORIGIN
    ) {
      throw new ApiError(403, "ORIGIN_NOT_ALLOWED", "This request did not come from the web app.");
    }
    return Promise.resolve();
  });

  app.get("/health", () => ({
    service: "conversation-knowledge-api",
    status: "ok" as const,
  }));

  if (options.services !== undefined) {
    registerAuthRoutes(app, options.services, options.environment);
    registerKnowledgeRoutes(app, options.services);
  }

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ApiError) {
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, requestId: request.id },
      });
    }
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: {
          code: "VALIDATION_ERROR",
          message: error.issues[0]?.message ?? "The request is invalid.",
          requestId: request.id,
        },
      });
    }
    if (error instanceof DomainInvariantError) {
      return reply.status(error.code.endsWith("NOT_FOUND") ? 404 : 400).send({
        error: { code: error.code, message: error.message, requestId: request.id },
      });
    }
    request.log.error({ err: error }, "Request failed");

    void reply.status(500).send({
      error: {
        code: "INTERNAL_SERVER_ERROR",
        message: "An unexpected error occurred.",
        requestId: request.id,
      },
    });
  });

  return app;
}
