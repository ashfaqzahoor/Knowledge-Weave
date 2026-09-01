import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import { DomainInvariantError } from "@conversation-knowledge/database";
import { ImporterError, MAX_FILE_BYTES } from "@conversation-knowledge/importers";
import Fastify, { type FastifyInstance, type FastifyServerOptions } from "fastify";
import { ZodError } from "zod";

import type { AppEnvironment } from "../config/env.js";
import { registerAuthRoutes } from "../routes/auth.js";
import { registerKnowledgeRoutes } from "../routes/knowledge.js";
import { registerImportRoutes } from "../routes/imports.js";
import { ApiError } from "./api-error.js";
import type { ApiServices } from "./services.js";

export interface CreateAppOptions {
  environment: AppEnvironment;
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

  app.addContentTypeParser(
    "application/octet-stream",
    { bodyLimit: MAX_FILE_BYTES, parseAs: "buffer" },
    (_request, body, done) => done(null, body),
  );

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
    registerImportRoutes(app, options.services);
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
    if (error instanceof ImporterError) {
      const unavailableCodes = new Set([
        "CHATGPT_SHARE_UNAVAILABLE",
        "CLAUDE_SHARE_UNAVAILABLE",
        "GEMINI_SHARE_UNAVAILABLE",
      ]);
      const upstreamFormatCodes = new Set([
        "CHATGPT_RESPONSE_INVALID",
        "CLAUDE_RESPONSE_INVALID",
        "GEMINI_RESPONSE_INVALID",
      ]);
      const statusCode =
        error.code === "FILE_SIZE_EXCEEDED" || error.code === "SHARED_URL_RESPONSE_TOO_LARGE"
          ? 413
          : unavailableCodes.has(error.code)
            ? 404
            : error.code === "SHARED_URL_FETCH_FAILED" || upstreamFormatCodes.has(error.code)
              ? 502
              : error.code === "FILE_TYPE_MISMATCH" || error.code === "FILE_TYPE_UNSUPPORTED"
                ? 415
                : 400;
      return reply.status(statusCode).send({
        error: { code: error.code, message: error.message, requestId: request.id },
      });
    }
    const clientStatusCode =
      typeof error === "object" &&
      error !== null &&
      "statusCode" in error &&
      typeof error.statusCode === "number"
        ? error.statusCode
        : undefined;
    if (clientStatusCode !== undefined && clientStatusCode >= 400 && clientStatusCode < 500) {
      return reply.status(clientStatusCode).send({
        error: {
          code: "REQUEST_REJECTED",
          message:
            clientStatusCode === 413
              ? "The uploaded file is too large."
              : error instanceof Error
                ? error.message
                : "The request was rejected.",
          requestId: request.id,
        },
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
