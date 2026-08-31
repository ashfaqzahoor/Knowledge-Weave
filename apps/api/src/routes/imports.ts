import { ConversationProvider } from "@conversation-knowledge/importers";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { ApiError } from "../app/api-error.js";
import type { ApiServices } from "../app/services.js";
import { authenticate } from "./auth.js";

const spaceParams = z.object({ spaceId: z.string().uuid() });
const importHeaders = z.object({
  "x-file-name": z.string().min(1).max(720),
  "x-file-media-type": z.string().max(120).optional(),
  "x-conversation-provider": z.enum(ConversationProvider).optional(),
});
const sharedUrlBody = z.object({ url: z.string().trim().min(1).max(1_024) }).strict();

function decodeFileName(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    throw new ApiError(400, "FILE_NAME_INVALID", "The uploaded filename is not valid.");
  }
}

export function registerImportRoutes(app: FastifyInstance, services: ApiServices): void {
  app.post("/api/v1/guest/imports/url", async (request, reply) => {
    const { url } = sharedUrlBody.parse(request.body);
    const result = await services.guestImports.importUrl(url);
    return reply.status(200).send(result);
  });

  app.post("/api/v1/guest/imports/file", async (request, reply) => {
    const headers = importHeaders.parse(request.headers);
    if (!Buffer.isBuffer(request.body)) {
      throw new ApiError(400, "FILE_CONTENT_INVALID", "A file body is required.");
    }
    const result = await services.guestImports.importFile({
      fileName: decodeFileName(headers["x-file-name"]),
      ...(headers["x-file-media-type"] === undefined
        ? {}
        : { mediaType: headers["x-file-media-type"] }),
      ...(headers["x-conversation-provider"] === undefined
        ? {}
        : { provider: headers["x-conversation-provider"] }),
      bytes: request.body,
    });
    return reply.status(200).send(result);
  });

  app.post("/api/v1/knowledge-spaces/:spaceId/imports/url", async (request, reply) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const { url } = sharedUrlBody.parse(request.body);
    const result = await services.chatGptImports.importUrl({
      ownerId: user.id,
      knowledgeSpaceId: spaceId,
      url,
    });
    return reply.status(result.reused ? 200 : 201).send(result);
  });

  app.post("/api/v1/knowledge-spaces/:spaceId/imports/file", async (request, reply) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const headers = importHeaders.parse(request.headers);
    if (!Buffer.isBuffer(request.body)) {
      throw new ApiError(400, "FILE_CONTENT_INVALID", "A file body is required.");
    }
    const result = await services.imports.importFile({
      ownerId: user.id,
      knowledgeSpaceId: spaceId,
      fileName: decodeFileName(headers["x-file-name"]),
      ...(headers["x-file-media-type"] === undefined
        ? {}
        : { mediaType: headers["x-file-media-type"] }),
      ...(headers["x-conversation-provider"] === undefined
        ? {}
        : { provider: headers["x-conversation-provider"] }),
      bytes: request.body,
    });
    return reply.status(result.reused ? 200 : 201).send(result);
  });
}
