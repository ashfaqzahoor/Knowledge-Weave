import { z } from "zod";

import { ConversationProvider, MESSAGE_ROLES } from "./types.js";

const metadataSchema = z.record(z.string(), z.unknown());

export const fixtureMessageSchema = z
  .object({
    externalId: z.string().min(1).max(512).optional(),
    index: z.number().int().nonnegative(),
    role: z.enum(MESSAGE_ROLES),
    content: z.string(),
    createdAt: z.iso.datetime({ offset: true }).optional(),
    metadata: metadataSchema.optional(),
  })
  .strict();

export const fixtureConversationSchema = z
  .object({
    id: z.string().min(1).max(512),
    provider: z.enum(ConversationProvider),
    title: z.string().optional(),
    sourceUrl: z.url().optional(),
    createdAt: z.iso.datetime({ offset: true }).optional(),
    continuationOf: z.string().min(1).optional(),
    tags: z.array(z.string().min(1)).default([]),
    metadata: metadataSchema.optional(),
    messages: z.array(fixtureMessageSchema).min(1).max(5_000),
  })
  .strict();

export const fixtureCollectionSchema = z
  .object({
    schemaVersion: z.literal(1),
    workspace: z.string().min(1),
    knowledgeSpace: z.string().min(1),
    metadata: metadataSchema.optional(),
    conversations: z.array(fixtureConversationSchema).max(1_000),
  })
  .strict();

export type FixtureMessage = z.infer<typeof fixtureMessageSchema>;
export type FixtureConversation = z.infer<typeof fixtureConversationSchema>;
export type FixtureCollection = z.infer<typeof fixtureCollectionSchema>;
