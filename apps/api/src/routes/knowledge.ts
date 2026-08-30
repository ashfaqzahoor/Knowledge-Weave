import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { notFound } from "../app/api-error.js";
import type { ApiServices } from "../app/services.js";
import { authenticate } from "./auth.js";

const idParams = z.object({ id: z.string().uuid() });
const spaceParams = z.object({ spaceId: z.string().uuid() });
const conceptParams = spaceParams.extend({ conceptId: z.string().uuid() });
const workspaceParams = z.object({ workspaceId: z.string().uuid() });
const namedResource = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4_000).optional(),
});
const noteInput = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(100_000),
  conceptId: z.string().uuid().optional(),
});
const taskInput = z.object({
  title: z.string().trim().min(1).max(240),
  description: z.string().trim().max(10_000).optional(),
  conceptId: z.string().uuid().optional(),
});
const taskStatusInput = z.object({
  status: z.enum(["TODO", "IN_PROGRESS", "COMPLETED", "CANCELED"]),
});
const reviewInput = z.object({
  decision: z.enum(["ACCEPTED", "REJECTED", "IGNORED"]),
  candidateConceptId: z.string().uuid().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  reason: z.string().trim().max(2_000).optional(),
});

function optional(value: string | null): string | undefined {
  return value ?? undefined;
}

export function registerKnowledgeRoutes(app: FastifyInstance, services: ApiServices): void {
  app.get("/api/v1/workspaces", async (request) => {
    const user = await authenticate(request, services);
    const rows = await services.workspaces.listOwned(user.id);
    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      ...(row.description === null ? {} : { description: row.description }),
      knowledgeSpaceCount: row.knowledgeSpaceCount,
    }));
  });

  app.post("/api/v1/workspaces", async (request, reply) => {
    const user = await authenticate(request, services);
    const input = namedResource.parse(request.body);
    const row = await services.workspaces.create({ ownerId: user.id, ...input });
    return reply.status(201).send({
      id: row.id,
      name: row.name,
      ...(row.description === null ? {} : { description: row.description }),
      knowledgeSpaceCount: 0,
    });
  });

  app.get("/api/v1/workspaces/:workspaceId/knowledge-spaces", async (request) => {
    const user = await authenticate(request, services);
    const { workspaceId } = workspaceParams.parse(request.params);
    const rows = await services.workspaces.listKnowledgeSpaces(user.id, workspaceId);
    if (rows === undefined) throw notFound("Workspace not found.");
    return rows.map((row) => ({
      id: row.id,
      workspaceId: row.workspaceId,
      name: row.name,
      ...(row.description === null ? {} : { description: row.description }),
      conceptCount: row.conceptCount,
      pendingSuggestionCount: row.pendingSuggestionCount,
    }));
  });

  app.post("/api/v1/workspaces/:workspaceId/knowledge-spaces", async (request, reply) => {
    const user = await authenticate(request, services);
    const { workspaceId } = workspaceParams.parse(request.params);
    const input = namedResource.parse(request.body);
    const row = await services.workspaces.createKnowledgeSpace(user.id, { workspaceId, ...input });
    if (row === undefined) throw notFound("Workspace not found.");
    return reply.status(201).send({
      id: row.id,
      workspaceId,
      name: row.name,
      ...(row.description === null ? {} : { description: row.description }),
      conceptCount: 0,
      pendingSuggestionCount: 0,
    });
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/overview", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const result = await services.knowledge.overview(user.id, spaceId);
    if (result === undefined) throw notFound("Knowledge space not found.");
    return {
      space: {
        id: result.space.id,
        workspaceId: result.space.workspaceId,
        name: result.space.name,
        ...(result.space.description === null ? {} : { description: result.space.description }),
        conceptCount: result.concepts.length,
        pendingSuggestionCount: result.pendingSuggestionCount,
      },
      nodes: result.concepts.map((concept) => ({
        id: concept.id,
        name: concept.canonicalName,
        ...(concept.description === null ? {} : { description: concept.description }),
        confidence: concept.confidence,
        parentIds: concept.parentIds,
        sourceCount: concept.sourceCount,
      })),
      noteCount: result.noteCount,
      openTaskCount: result.openTaskCount,
    };
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/concepts/:conceptId", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId, conceptId } = conceptParams.parse(request.params);
    const result = await services.knowledge.conceptDetail(user.id, spaceId, conceptId);
    if (result === undefined) throw notFound("Concept not found.");
    return {
      id: result.concept.id,
      name: result.concept.canonicalName,
      ...(result.concept.description === null ? {} : { description: result.concept.description }),
      confidence: result.concept.confidence,
      status: result.concept.status,
      relationships: result.relationships,
      sources: result.sources.map((source) => ({
        ...source,
        conversationTitle: optional(source.conversationTitle),
        sourceUrl: optional(source.sourceUrl),
      })),
    };
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/inbox", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const rows = await services.knowledge.inbox(user.id, spaceId);
    if (rows === undefined) throw notFound("Knowledge space not found.");
    return rows.map(({ suggestion, subjectName, candidateName }) => ({
      id: suggestion.id,
      type: suggestion.type,
      confidence: suggestion.confidence,
      rationale: suggestion.rationale,
      ...(suggestion.subjectConceptId === null || subjectName === undefined
        ? {}
        : { subject: { id: suggestion.subjectConceptId, name: subjectName } }),
      ...(suggestion.candidateConceptId === null || candidateName === undefined
        ? {}
        : { candidate: { id: suggestion.candidateConceptId, name: candidateName } }),
      payload: suggestion.payload,
      createdAt: suggestion.createdAt.toISOString(),
    }));
  });

  app.post("/api/v1/inbox/:id/review", async (request) => {
    const user = await authenticate(request, services);
    const { id } = idParams.parse(request.params);
    const input = reviewInput.parse(request.body);
    const result = await services.inbox.review({
      ownerId: user.id,
      userId: user.id,
      suggestionId: id,
      ...input,
    });
    return { id: result.id, status: result.status };
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/notes", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const rows = await services.content.listNotes(user.id, spaceId);
    if (rows === undefined) throw notFound("Knowledge space not found.");
    return rows.map((row) => ({
      id: row.id,
      conceptId: optional(row.conceptId),
      title: optional(row.title),
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  });

  app.post("/api/v1/knowledge-spaces/:spaceId/notes", async (request, reply) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const input = noteInput.parse(request.body);
    const row = await services.content.createNote(user.id, { knowledgeSpaceId: spaceId, ...input });
    if (row === undefined) throw notFound("Knowledge space not found.");
    return reply.status(201).send({
      id: row.id,
      conceptId: optional(row.conceptId),
      title: optional(row.title),
      body: row.body,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/tasks", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const rows = await services.content.listTasks(user.id, spaceId);
    if (rows === undefined) throw notFound("Knowledge space not found.");
    return rows.map((row) => ({
      id: row.id,
      conceptId: optional(row.conceptId),
      title: row.title,
      description: optional(row.description),
      status: row.status,
      generated: row.generated,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    }));
  });

  app.post("/api/v1/knowledge-spaces/:spaceId/tasks", async (request, reply) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const input = taskInput.parse(request.body);
    const row = await services.content.createTask(user.id, { knowledgeSpaceId: spaceId, ...input });
    if (row === undefined) throw notFound("Knowledge space not found.");
    return reply.status(201).send({
      id: row.id,
      conceptId: optional(row.conceptId),
      title: row.title,
      description: optional(row.description),
      status: row.status,
      generated: row.generated,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    });
  });

  app.patch("/api/v1/tasks/:id", async (request) => {
    const user = await authenticate(request, services);
    const { id } = idParams.parse(request.params);
    const { status } = taskStatusInput.parse(request.body);
    const row = await services.content.updateTaskStatus(user.id, id, status);
    if (row === undefined) throw notFound("Task not found.");
    return {
      id: row.id,
      conceptId: optional(row.conceptId),
      title: row.title,
      description: optional(row.description),
      status: row.status,
      generated: row.generated,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  });

  app.get("/api/v1/knowledge-spaces/:spaceId/search", async (request) => {
    const user = await authenticate(request, services);
    const { spaceId } = spaceParams.parse(request.params);
    const { q } = z.object({ q: z.string().trim().max(500).default("") }).parse(request.query);
    if (q.length === 0) return [];
    const rows = await services.knowledge.search(user.id, spaceId, q);
    if (rows === undefined) throw notFound("Knowledge space not found.");
    return rows;
  });
}
