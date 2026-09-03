import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  vector,
  varchar,
} from "drizzle-orm/pg-core";

export const providerEnum = pgEnum("provider", ["CHATGPT", "CLAUDE", "GEMINI", "OTHER"]);
export const messageRoleEnum = pgEnum("message_role", ["USER", "ASSISTANT", "SYSTEM", "TOOL"]);
export const conceptStatusEnum = pgEnum("concept_status", ["ACTIVE", "ARCHIVED", "MERGED"]);
export const relationshipTypeEnum = pgEnum("relationship_type", [
  "PART_OF",
  "PARENT_OF",
  "PREREQUISITE_OF",
  "RELATED_TO",
  "USED_FOR",
  "DEPENDS_ON",
  "IMPLEMENTS",
  "CONTRASTS_WITH",
  "MENTIONED_WITH",
]);
export const reviewStatusEnum = pgEnum("review_status", ["PROPOSED", "ACCEPTED", "REJECTED"]);
export const createdByEnum = pgEnum("created_by", ["SYSTEM", "USER"]);
export const suggestionTypeEnum = pgEnum("suggestion_type", [
  "NEW_CONCEPT",
  "MERGE_CONCEPT",
  "MOVE_CONCEPT",
  "NEW_RELATIONSHIP",
  "POSSIBLE_CONFLICT",
  "RENAME_CONCEPT",
]);
export const suggestionStatusEnum = pgEnum("suggestion_status", [
  "PENDING",
  "ACCEPTED",
  "REJECTED",
  "IGNORED",
]);
export const taskStatusEnum = pgEnum("task_status", [
  "TODO",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELED",
]);
export const claimStatusEnum = pgEnum("claim_status", ["ACTIVE", "ARCHIVED"]);
export const conflictStatusEnum = pgEnum("conflict_status", ["OPEN", "RESOLVED", "DISMISSED"]);
export const importStatusEnum = pgEnum("import_status", [
  "PENDING",
  "FETCHING",
  "PARSING",
  "ANALYZING",
  "REVIEW_REQUIRED",
  "COMPLETED",
  "FAILED",
]);
export const importKindEnum = pgEnum("import_kind", ["FIXTURE", "FILE", "URL", "TEXT"]);
export const revisionActionEnum = pgEnum("revision_action", [
  "CREATED",
  "UPDATED",
  "ARCHIVED",
  "RESTORED",
  "MERGED",
  "MOVED",
]);

const auditTimestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    passwordHash: text("password_hash").notNull(),
    displayName: varchar("display_name", { length: 120 }),
    ...auditTimestamps(),
  },
  (table) => [uniqueIndex("users_email_unique").on(sql`lower(${table.email})`)],
);

export const userSessions = pgTable(
  "user_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: varchar("token_hash", { length: 64 }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("user_sessions_token_hash_unique").on(table.tokenHash),
    index("user_sessions_user_expires_idx").on(table.userId, table.expiresAt),
    index("user_sessions_expires_idx").on(table.expiresAt),
  ],
);

export const workspaces = pgTable(
  "workspaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    description: text("description"),
    ...auditTimestamps(),
  },
  (table) => [
    index("workspaces_owner_idx").on(table.ownerId),
    uniqueIndex("workspaces_owner_name_unique").on(table.ownerId, sql`lower(${table.name})`),
  ],
);

export const knowledgeSpaces = pgTable(
  "knowledge_spaces",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 160 }).notNull(),
    description: text("description"),
    ...auditTimestamps(),
  },
  (table) => [
    index("knowledge_spaces_workspace_idx").on(table.workspaceId),
    uniqueIndex("knowledge_spaces_workspace_name_unique").on(
      table.workspaceId,
      sql`lower(${table.name})`,
    ),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeSpaceId: uuid("knowledge_space_id").references(() => knowledgeSpaces.id, {
      onDelete: "set null",
    }),
    provider: providerEnum("provider").notNull(),
    externalId: varchar("external_id", { length: 512 }),
    title: text("title"),
    sourceUrl: text("source_url"),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    messageCount: integer("message_count").default(0).notNull(),
    lastMessagePosition: integer("last_message_position"),
    providerCreatedAt: timestamp("provider_created_at", { withTimezone: true }),
    lastImportedAt: timestamp("last_imported_at", { withTimezone: true }).defaultNow().notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    index("conversations_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("conversations_space_idx").on(table.knowledgeSpaceId),
    index("conversations_content_hash_idx").on(table.workspaceId, table.contentHash),
    index("conversations_search_idx").using(
      "gin",
      sql`(setweight(to_tsvector('simple', coalesce(${table.title}, '')), 'A') || setweight(to_tsvector('simple', coalesce(${table.externalId}, '')), 'B'))`,
    ),
    uniqueIndex("conversations_external_id_unique")
      .on(table.workspaceId, table.provider, table.externalId)
      .where(sql`${table.externalId} is not null`),
    check("conversations_message_count_nonnegative", sql`${table.messageCount} >= 0`),
  ],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    externalId: varchar("external_id", { length: 512 }),
    position: integer("position").notNull(),
    role: messageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    providerCreatedAt: timestamp("provider_created_at", { withTimezone: true }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().default({}).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("messages_conversation_position_unique").on(table.conversationId, table.position),
    uniqueIndex("messages_conversation_hash_unique").on(table.conversationId, table.contentHash),
    index("messages_conversation_created_idx").on(table.conversationId, table.createdAt),
    index("messages_content_search_idx").using("gin", sql`to_tsvector('simple', ${table.content})`),
    check("messages_position_nonnegative", sql`${table.position} >= 0`),
    check("messages_content_not_blank", sql`length(btrim(${table.content})) > 0`),
  ],
);

export const topics = pgTable(
  "topics",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 240 }).notNull(),
    normalizedTitle: varchar("normalized_title", { length: 240 }).notNull(),
    description: text("description"),
    firstMessagePosition: integer("first_message_position"),
    lastMessagePosition: integer("last_message_position"),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("topics_space_normalized_title_unique").on(
      table.knowledgeSpaceId,
      table.normalizedTitle,
    ),
    index("topics_space_created_idx").on(table.knowledgeSpaceId, table.createdAt),
    check(
      "topics_position_range_valid",
      sql`${table.firstMessagePosition} is null or ${table.lastMessagePosition} is null or ${table.firstMessagePosition} <= ${table.lastMessagePosition}`,
    ),
  ],
);

export const concepts = pgTable(
  "concepts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    canonicalName: varchar("canonical_name", { length: 240 }).notNull(),
    normalizedName: varchar("normalized_name", { length: 240 }).notNull(),
    description: text("description"),
    confidence: real("confidence").notNull(),
    status: conceptStatusEnum("status").default("ACTIVE").notNull(),
    mergedIntoId: uuid("merged_into_id").references((): AnyPgColumn => concepts.id, {
      onDelete: "set null",
    }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("concepts_workspace_normalized_name_unique").on(
      table.workspaceId,
      table.normalizedName,
    ),
    index("concepts_workspace_status_idx").on(table.workspaceId, table.status),
    index("concepts_merged_into_idx").on(table.mergedIntoId),
    index("concepts_search_idx").using(
      "gin",
      sql`(setweight(to_tsvector('simple', ${table.canonicalName}), 'A') || setweight(to_tsvector('simple', coalesce(${table.description}, '')), 'B'))`,
    ),
    check("concepts_confidence_range", sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
    check(
      "concepts_merge_state_valid",
      sql`(${table.status} = 'MERGED' and ${table.mergedIntoId} is not null) or (${table.status} <> 'MERGED' and ${table.mergedIntoId} is null)`,
    ),
    check(
      "concepts_not_merged_into_self",
      sql`${table.mergedIntoId} is null or ${table.mergedIntoId} <> ${table.id}`,
    ),
  ],
);

export const conceptSpaces = pgTable(
  "concept_spaces",
  {
    conceptId: uuid("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.conceptId, table.knowledgeSpaceId] }),
    index("concept_spaces_space_idx").on(table.knowledgeSpaceId),
  ],
);

export const conceptEmbeddings = pgTable(
  "concept_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conceptId: uuid("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    model: varchar("model", { length: 128 }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    embedding: vector("embedding", { dimensions: 384 }).notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("concept_embeddings_concept_model_unique").on(table.conceptId, table.model),
    index("concept_embeddings_cosine_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
);

export const messageEmbeddings = pgTable(
  "message_embeddings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    messageId: uuid("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    model: varchar("model", { length: 128 }).notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    embedding: vector("embedding", { dimensions: 384 }).notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("message_embeddings_message_model_unique").on(table.messageId, table.model),
    index("message_embeddings_cosine_idx").using("hnsw", table.embedding.op("vector_cosine_ops")),
  ],
);

export const relationships = pgTable(
  "relationships",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    sourceConceptId: uuid("source_concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    targetConceptId: uuid("target_concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    relationshipType: relationshipTypeEnum("relationship_type").notNull(),
    confidence: real("confidence").notNull(),
    createdBy: createdByEnum("created_by").notNull(),
    createdByUserId: uuid("created_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    status: reviewStatusEnum("status").default("PROPOSED").notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("relationships_space_edge_unique").on(
      table.knowledgeSpaceId,
      table.sourceConceptId,
      table.targetConceptId,
      table.relationshipType,
    ),
    index("relationships_source_idx").on(table.sourceConceptId, table.status),
    index("relationships_target_idx").on(table.targetConceptId, table.status),
    check(
      "relationships_distinct_concepts",
      sql`${table.sourceConceptId} <> ${table.targetConceptId}`,
    ),
    check(
      "relationships_confidence_range",
      sql`${table.confidence} >= 0 and ${table.confidence} <= 1`,
    ),
    check(
      "relationships_creator_valid",
      sql`(${table.createdBy} = 'USER' and ${table.createdByUserId} is not null) or ${table.createdBy} = 'SYSTEM'`,
    ),
  ],
);

export const claims = pgTable(
  "claims",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conceptId: uuid("concept_id")
      .notNull()
      .references(() => concepts.id, { onDelete: "cascade" }),
    statement: text("statement").notNull(),
    normalizedStatement: text("normalized_statement").notNull(),
    confidence: real("confidence").notNull(),
    status: claimStatusEnum("status").default("ACTIVE").notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("claims_concept_statement_unique").on(table.conceptId, table.normalizedStatement),
    index("claims_concept_status_idx").on(table.conceptId, table.status),
    check("claims_statement_not_blank", sql`length(btrim(${table.statement})) > 0`),
    check("claims_confidence_range", sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
  ],
);

export const sources = pgTable(
  "sources",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conceptId: uuid("concept_id").references(() => concepts.id, { onDelete: "cascade" }),
    claimId: uuid("claim_id").references(() => claims.id, { onDelete: "cascade" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    startMessageId: uuid("start_message_id").references(() => messages.id, {
      onDelete: "set null",
    }),
    endMessageId: uuid("end_message_id").references(() => messages.id, { onDelete: "set null" }),
    startPosition: integer("start_position").notNull(),
    endPosition: integer("end_position").notNull(),
    extractor: varchar("extractor", { length: 160 }).notNull(),
    extractorVersion: varchar("extractor_version", { length: 80 }).notNull(),
    confidence: real("confidence").notNull(),
    extractedAt: timestamp("extracted_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("sources_concept_idx").on(table.conceptId),
    index("sources_claim_idx").on(table.claimId),
    index("sources_conversation_range_idx").on(
      table.conversationId,
      table.startPosition,
      table.endPosition,
    ),
    check(
      "sources_target_present",
      sql`${table.conceptId} is not null or ${table.claimId} is not null`,
    ),
    check(
      "sources_range_valid",
      sql`${table.startPosition} >= 0 and ${table.startPosition} <= ${table.endPosition}`,
    ),
    check("sources_confidence_range", sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
  ],
);

export const knowledgeSuggestions = pgTable(
  "knowledge_suggestions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    type: suggestionTypeEnum("type").notNull(),
    status: suggestionStatusEnum("status").default("PENDING").notNull(),
    deduplicationKey: varchar("deduplication_key", { length: 128 }),
    subjectConceptId: uuid("subject_concept_id").references(() => concepts.id, {
      onDelete: "cascade",
    }),
    candidateConceptId: uuid("candidate_concept_id").references(() => concepts.id, {
      onDelete: "set null",
    }),
    confidence: real("confidence").notNull(),
    rationale: text("rationale").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().default({}).notNull(),
    reviewedByUserId: uuid("reviewed_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("knowledge_suggestions_pending_dedup_unique")
      .on(table.knowledgeSpaceId, table.deduplicationKey)
      .where(sql`${table.status} = 'PENDING' and ${table.deduplicationKey} is not null`),
    index("knowledge_suggestions_inbox_idx").on(
      table.knowledgeSpaceId,
      table.status,
      table.createdAt,
    ),
    check(
      "knowledge_suggestions_confidence_range",
      sql`${table.confidence} >= 0 and ${table.confidence} <= 1`,
    ),
    check(
      "knowledge_suggestions_review_state_valid",
      sql`(${table.status} = 'PENDING' and ${table.reviewedAt} is null) or (${table.status} <> 'PENDING' and ${table.reviewedAt} is not null)`,
    ),
  ],
);

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    authorId: uuid("author_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: uuid("concept_id").references(() => concepts.id, { onDelete: "set null" }),
    title: varchar("title", { length: 240 }),
    body: text("body").notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    index("notes_space_updated_idx").on(table.knowledgeSpaceId, table.updatedAt),
    index("notes_concept_idx").on(table.conceptId),
    check("notes_body_not_blank", sql`length(btrim(${table.body})) > 0`),
  ],
);

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    conceptId: uuid("concept_id").references(() => concepts.id, { onDelete: "set null" }),
    title: varchar("title", { length: 240 }).notNull(),
    description: text("description"),
    status: taskStatusEnum("status").default("TODO").notNull(),
    generated: boolean("generated").default(false).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...auditTimestamps(),
  },
  (table) => [
    index("tasks_space_status_idx").on(table.knowledgeSpaceId, table.status, table.createdAt),
    index("tasks_concept_idx").on(table.conceptId),
    check("tasks_title_not_blank", sql`length(btrim(${table.title})) > 0`),
    check(
      "tasks_completion_state_valid",
      sql`(${table.status} = 'COMPLETED' and ${table.completedAt} is not null) or (${table.status} <> 'COMPLETED' and ${table.completedAt} is null)`,
    ),
  ],
);

export const decisions = pgTable(
  "decisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    conceptId: uuid("concept_id").references(() => concepts.id, { onDelete: "set null" }),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    rationale: jsonb("rationale").$type<string[]>().default([]).notNull(),
    alternatives: jsonb("alternatives").$type<string[]>().default([]).notNull(),
    confidence: real("confidence").notNull(),
    messagePosition: integer("message_position").default(0).notNull(),
    status: varchar("status", { length: 50 }).default("RECORDED").notNull(),
    ...auditTimestamps(),
  },
  (table) => [
    index("decisions_space_idx").on(table.knowledgeSpaceId, table.createdAt),
    index("decisions_concept_idx").on(table.conceptId),
    index("decisions_conversation_idx").on(table.conversationId),
    check("decisions_title_not_blank", sql`length(btrim(${table.title})) > 0`),
    check("decisions_confidence_range", sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
  ],
);

export const conflicts = pgTable(
  "conflicts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    knowledgeSpaceId: uuid("knowledge_space_id")
      .notNull()
      .references(() => knowledgeSpaces.id, { onDelete: "cascade" }),
    leftClaimId: uuid("left_claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    rightClaimId: uuid("right_claim_id")
      .notNull()
      .references(() => claims.id, { onDelete: "cascade" }),
    confidence: real("confidence").notNull(),
    rationale: text("rationale").notNull(),
    signals: jsonb("signals").$type<string[]>().default([]).notNull(),
    status: conflictStatusEnum("status").default("OPEN").notNull(),
    resolution: text("resolution"),
    resolvedByUserId: uuid("resolved_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("conflicts_claim_pair_unique").on(
      table.knowledgeSpaceId,
      table.leftClaimId,
      table.rightClaimId,
    ),
    index("conflicts_space_status_idx").on(table.knowledgeSpaceId, table.status),
    check("conflicts_distinct_claims", sql`${table.leftClaimId} <> ${table.rightClaimId}`),
    check("conflicts_confidence_range", sql`${table.confidence} >= 0 and ${table.confidence} <= 1`),
  ],
);

export const revisions = pgTable(
  "revisions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    actorType: createdByEnum("actor_type").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    entityType: varchar("entity_type", { length: 80 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    action: revisionActionEnum("action").notNull(),
    previousValue: jsonb("previous_value").$type<Record<string, unknown>>(),
    currentValue: jsonb("current_value").$type<Record<string, unknown>>(),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("revisions_entity_timeline_idx").on(
      table.workspaceId,
      table.entityType,
      table.entityId,
      table.createdAt,
    ),
    check(
      "revisions_actor_valid",
      sql`(${table.actorType} = 'USER' and ${table.actorUserId} is not null) or ${table.actorType} = 'SYSTEM'`,
    ),
  ],
);

export const importJobs = pgTable(
  "import_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    knowledgeSpaceId: uuid("knowledge_space_id").references(() => knowledgeSpaces.id, {
      onDelete: "set null",
    }),
    conversationId: uuid("conversation_id").references(() => conversations.id, {
      onDelete: "set null",
    }),
    kind: importKindEnum("kind").notNull(),
    provider: providerEnum("provider"),
    status: importStatusEnum("status").default("PENDING").notNull(),
    idempotencyKey: varchar("idempotency_key", { length: 128 }).notNull(),
    sourceLabel: text("source_label"),
    messageCount: integer("message_count").default(0).notNull(),
    processedMessageCount: integer("processed_message_count").default(0).notNull(),
    errorCode: varchar("error_code", { length: 120 }),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    ...auditTimestamps(),
  },
  (table) => [
    uniqueIndex("import_jobs_workspace_idempotency_unique").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    index("import_jobs_workspace_status_idx").on(table.workspaceId, table.status, table.createdAt),
    check(
      "import_jobs_counts_valid",
      sql`${table.messageCount} >= 0 and ${table.processedMessageCount} >= 0 and ${table.processedMessageCount} <= ${table.messageCount}`,
    ),
  ],
);

export type User = typeof users.$inferSelect;
export type UserSession = typeof userSessions.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Workspace = typeof workspaces.$inferSelect;
export type KnowledgeSpace = typeof knowledgeSpaces.$inferSelect;
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type Topic = typeof topics.$inferSelect;
export type Concept = typeof concepts.$inferSelect;
export type ConceptEmbedding = typeof conceptEmbeddings.$inferSelect;
export type MessageEmbedding = typeof messageEmbeddings.$inferSelect;
export type Relationship = typeof relationships.$inferSelect;
export type Source = typeof sources.$inferSelect;
export type Claim = typeof claims.$inferSelect;
export type Conflict = typeof conflicts.$inferSelect;
export type KnowledgeSuggestion = typeof knowledgeSuggestions.$inferSelect;
export type Note = typeof notes.$inferSelect;
export type Task = typeof tasks.$inferSelect;
export type Decision = typeof decisions.$inferSelect;
export type NewDecision = typeof decisions.$inferInsert;
export type Revision = typeof revisions.$inferSelect;
export type ImportJob = typeof importJobs.$inferSelect;
