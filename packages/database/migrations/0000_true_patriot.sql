CREATE TYPE "public"."claim_status" AS ENUM('ACTIVE', 'ARCHIVED');--> statement-breakpoint
CREATE TYPE "public"."concept_status" AS ENUM('ACTIVE', 'ARCHIVED', 'MERGED');--> statement-breakpoint
CREATE TYPE "public"."conflict_status" AS ENUM('OPEN', 'RESOLVED', 'DISMISSED');--> statement-breakpoint
CREATE TYPE "public"."created_by" AS ENUM('SYSTEM', 'USER');--> statement-breakpoint
CREATE TYPE "public"."import_kind" AS ENUM('FIXTURE', 'FILE', 'URL', 'TEXT');--> statement-breakpoint
CREATE TYPE "public"."import_status" AS ENUM('PENDING', 'FETCHING', 'PARSING', 'ANALYZING', 'REVIEW_REQUIRED', 'COMPLETED', 'FAILED');--> statement-breakpoint
CREATE TYPE "public"."message_role" AS ENUM('USER', 'ASSISTANT', 'SYSTEM', 'TOOL');--> statement-breakpoint
CREATE TYPE "public"."provider" AS ENUM('CHATGPT', 'CLAUDE', 'GEMINI', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."relationship_type" AS ENUM('PART_OF', 'PARENT_OF', 'PREREQUISITE_OF', 'RELATED_TO', 'USED_FOR', 'DEPENDS_ON', 'IMPLEMENTS', 'CONTRASTS_WITH', 'MENTIONED_WITH');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('PROPOSED', 'ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."revision_action" AS ENUM('CREATED', 'UPDATED', 'ARCHIVED', 'RESTORED', 'MERGED', 'MOVED');--> statement-breakpoint
CREATE TYPE "public"."suggestion_status" AS ENUM('PENDING', 'ACCEPTED', 'REJECTED', 'IGNORED');--> statement-breakpoint
CREATE TYPE "public"."suggestion_type" AS ENUM('NEW_CONCEPT', 'MERGE_CONCEPT', 'MOVE_CONCEPT', 'NEW_RELATIONSHIP', 'POSSIBLE_CONFLICT', 'RENAME_CONCEPT');--> statement-breakpoint
CREATE TYPE "public"."task_status" AS ENUM('TODO', 'IN_PROGRESS', 'COMPLETED', 'CANCELED');--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"concept_id" uuid NOT NULL,
	"statement" text NOT NULL,
	"normalized_statement" text NOT NULL,
	"confidence" real NOT NULL,
	"status" "claim_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_statement_not_blank" CHECK (length(btrim("claims"."statement")) > 0),
	CONSTRAINT "claims_confidence_range" CHECK ("claims"."confidence" >= 0 and "claims"."confidence" <= 1)
);
--> statement-breakpoint
CREATE TABLE "concept_spaces" (
	"concept_id" uuid NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concept_spaces_concept_id_knowledge_space_id_pk" PRIMARY KEY("concept_id","knowledge_space_id")
);
--> statement-breakpoint
CREATE TABLE "concepts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"canonical_name" varchar(240) NOT NULL,
	"normalized_name" varchar(240) NOT NULL,
	"description" text,
	"confidence" real NOT NULL,
	"status" "concept_status" DEFAULT 'ACTIVE' NOT NULL,
	"merged_into_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "concepts_confidence_range" CHECK ("concepts"."confidence" >= 0 and "concepts"."confidence" <= 1),
	CONSTRAINT "concepts_merge_state_valid" CHECK (("concepts"."status" = 'MERGED' and "concepts"."merged_into_id" is not null) or ("concepts"."status" <> 'MERGED' and "concepts"."merged_into_id" is null)),
	CONSTRAINT "concepts_not_merged_into_self" CHECK ("concepts"."merged_into_id" is null or "concepts"."merged_into_id" <> "concepts"."id")
);
--> statement-breakpoint
CREATE TABLE "conflicts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"left_claim_id" uuid NOT NULL,
	"right_claim_id" uuid NOT NULL,
	"confidence" real NOT NULL,
	"status" "conflict_status" DEFAULT 'OPEN' NOT NULL,
	"resolution" text,
	"resolved_by_user_id" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conflicts_distinct_claims" CHECK ("conflicts"."left_claim_id" <> "conflicts"."right_claim_id"),
	CONSTRAINT "conflicts_confidence_range" CHECK ("conflicts"."confidence" >= 0 and "conflicts"."confidence" <= 1)
);
--> statement-breakpoint
CREATE TABLE "conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"knowledge_space_id" uuid,
	"provider" "provider" NOT NULL,
	"external_id" varchar(512),
	"title" text,
	"source_url" text,
	"content_hash" varchar(64) NOT NULL,
	"message_count" integer DEFAULT 0 NOT NULL,
	"last_message_position" integer,
	"provider_created_at" timestamp with time zone,
	"last_imported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conversations_message_count_nonnegative" CHECK ("conversations"."message_count" >= 0)
);
--> statement-breakpoint
CREATE TABLE "import_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"knowledge_space_id" uuid,
	"conversation_id" uuid,
	"kind" "import_kind" NOT NULL,
	"provider" "provider",
	"status" "import_status" DEFAULT 'PENDING' NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"source_label" text,
	"message_count" integer DEFAULT 0 NOT NULL,
	"processed_message_count" integer DEFAULT 0 NOT NULL,
	"error_code" varchar(120),
	"error_message" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "import_jobs_counts_valid" CHECK ("import_jobs"."message_count" >= 0 and "import_jobs"."processed_message_count" >= 0 and "import_jobs"."processed_message_count" <= "import_jobs"."message_count")
);
--> statement-breakpoint
CREATE TABLE "knowledge_spaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "knowledge_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"type" "suggestion_type" NOT NULL,
	"status" "suggestion_status" DEFAULT 'PENDING' NOT NULL,
	"subject_concept_id" uuid,
	"candidate_concept_id" uuid,
	"confidence" real NOT NULL,
	"rationale" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"reviewed_by_user_id" uuid,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "knowledge_suggestions_confidence_range" CHECK ("knowledge_suggestions"."confidence" >= 0 and "knowledge_suggestions"."confidence" <= 1),
	CONSTRAINT "knowledge_suggestions_review_state_valid" CHECK (("knowledge_suggestions"."status" = 'PENDING' and "knowledge_suggestions"."reviewed_at" is null) or ("knowledge_suggestions"."status" <> 'PENDING' and "knowledge_suggestions"."reviewed_at" is not null))
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"conversation_id" uuid NOT NULL,
	"external_id" varchar(512),
	"position" integer NOT NULL,
	"role" "message_role" NOT NULL,
	"content" text NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"provider_created_at" timestamp with time zone,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messages_position_nonnegative" CHECK ("messages"."position" >= 0),
	CONSTRAINT "messages_content_not_blank" CHECK (length(btrim("messages"."content")) > 0)
);
--> statement-breakpoint
CREATE TABLE "notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"concept_id" uuid,
	"title" varchar(240),
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notes_body_not_blank" CHECK (length(btrim("notes"."body")) > 0)
);
--> statement-breakpoint
CREATE TABLE "relationships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"source_concept_id" uuid NOT NULL,
	"target_concept_id" uuid NOT NULL,
	"relationship_type" "relationship_type" NOT NULL,
	"confidence" real NOT NULL,
	"created_by" "created_by" NOT NULL,
	"created_by_user_id" uuid,
	"status" "review_status" DEFAULT 'PROPOSED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "relationships_distinct_concepts" CHECK ("relationships"."source_concept_id" <> "relationships"."target_concept_id"),
	CONSTRAINT "relationships_confidence_range" CHECK ("relationships"."confidence" >= 0 and "relationships"."confidence" <= 1),
	CONSTRAINT "relationships_creator_valid" CHECK (("relationships"."created_by" = 'USER' and "relationships"."created_by_user_id" is not null) or "relationships"."created_by" = 'SYSTEM')
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_type" "created_by" NOT NULL,
	"actor_user_id" uuid,
	"entity_type" varchar(80) NOT NULL,
	"entity_id" uuid NOT NULL,
	"action" "revision_action" NOT NULL,
	"previous_value" jsonb,
	"current_value" jsonb,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "revisions_actor_valid" CHECK (("revisions"."actor_type" = 'USER' and "revisions"."actor_user_id" is not null) or "revisions"."actor_type" = 'SYSTEM')
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"concept_id" uuid,
	"claim_id" uuid,
	"conversation_id" uuid NOT NULL,
	"start_message_id" uuid,
	"end_message_id" uuid,
	"start_position" integer NOT NULL,
	"end_position" integer NOT NULL,
	"extractor" varchar(160) NOT NULL,
	"extractor_version" varchar(80) NOT NULL,
	"confidence" real NOT NULL,
	"extracted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sources_target_present" CHECK ("sources"."concept_id" is not null or "sources"."claim_id" is not null),
	CONSTRAINT "sources_range_valid" CHECK ("sources"."start_position" >= 0 and "sources"."start_position" <= "sources"."end_position"),
	CONSTRAINT "sources_confidence_range" CHECK ("sources"."confidence" >= 0 and "sources"."confidence" <= 1)
);
--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"concept_id" uuid,
	"title" varchar(240) NOT NULL,
	"description" text,
	"status" "task_status" DEFAULT 'TODO' NOT NULL,
	"generated" boolean DEFAULT false NOT NULL,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tasks_title_not_blank" CHECK (length(btrim("tasks"."title")) > 0),
	CONSTRAINT "tasks_completion_state_valid" CHECK (("tasks"."status" = 'COMPLETED' and "tasks"."completed_at" is not null) or ("tasks"."status" <> 'COMPLETED' and "tasks"."completed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"title" varchar(240) NOT NULL,
	"normalized_title" varchar(240) NOT NULL,
	"description" text,
	"first_message_position" integer,
	"last_message_position" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topics_position_range_valid" CHECK ("topics"."first_message_position" is null or "topics"."last_message_position" is null or "topics"."first_message_position" <= "topics"."last_message_position")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"password_hash" text NOT NULL,
	"display_name" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" uuid NOT NULL,
	"name" varchar(160) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concept_spaces" ADD CONSTRAINT "concept_spaces_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concept_spaces" ADD CONSTRAINT "concept_spaces_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concepts" ADD CONSTRAINT "concepts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "concepts" ADD CONSTRAINT "concepts_merged_into_id_concepts_id_fk" FOREIGN KEY ("merged_into_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_left_claim_id_claims_id_fk" FOREIGN KEY ("left_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_right_claim_id_claims_id_fk" FOREIGN KEY ("right_claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conflicts" ADD CONSTRAINT "conflicts_resolved_by_user_id_users_id_fk" FOREIGN KEY ("resolved_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversations" ADD CONSTRAINT "conversations_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "import_jobs" ADD CONSTRAINT "import_jobs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_spaces" ADD CONSTRAINT "knowledge_spaces_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_subject_concept_id_concepts_id_fk" FOREIGN KEY ("subject_concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_candidate_concept_id_concepts_id_fk" FOREIGN KEY ("candidate_concept_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_reviewed_by_user_id_users_id_fk" FOREIGN KEY ("reviewed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notes" ADD CONSTRAINT "notes_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_source_concept_id_concepts_id_fk" FOREIGN KEY ("source_concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_target_concept_id_concepts_id_fk" FOREIGN KEY ("target_concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_start_message_id_messages_id_fk" FOREIGN KEY ("start_message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sources" ADD CONSTRAINT "sources_end_message_id_messages_id_fk" FOREIGN KEY ("end_message_id") REFERENCES "public"."messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topics" ADD CONSTRAINT "topics_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claims_concept_status_idx" ON "claims" USING btree ("concept_id","status");--> statement-breakpoint
CREATE INDEX "concept_spaces_space_idx" ON "concept_spaces" USING btree ("knowledge_space_id");--> statement-breakpoint
CREATE UNIQUE INDEX "concepts_workspace_normalized_name_unique" ON "concepts" USING btree ("workspace_id","normalized_name");--> statement-breakpoint
CREATE INDEX "concepts_workspace_status_idx" ON "concepts" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "concepts_merged_into_idx" ON "concepts" USING btree ("merged_into_id");--> statement-breakpoint
CREATE UNIQUE INDEX "conflicts_claim_pair_unique" ON "conflicts" USING btree ("knowledge_space_id","left_claim_id","right_claim_id");--> statement-breakpoint
CREATE INDEX "conflicts_space_status_idx" ON "conflicts" USING btree ("knowledge_space_id","status");--> statement-breakpoint
CREATE INDEX "conversations_workspace_created_idx" ON "conversations" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "conversations_space_idx" ON "conversations" USING btree ("knowledge_space_id");--> statement-breakpoint
CREATE INDEX "conversations_content_hash_idx" ON "conversations" USING btree ("workspace_id","content_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_external_id_unique" ON "conversations" USING btree ("workspace_id","provider","external_id") WHERE "conversations"."external_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "import_jobs_workspace_idempotency_unique" ON "import_jobs" USING btree ("workspace_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "import_jobs_workspace_status_idx" ON "import_jobs" USING btree ("workspace_id","status","created_at");--> statement-breakpoint
CREATE INDEX "knowledge_spaces_workspace_idx" ON "knowledge_spaces" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "knowledge_spaces_workspace_name_unique" ON "knowledge_spaces" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
CREATE INDEX "knowledge_suggestions_inbox_idx" ON "knowledge_suggestions" USING btree ("knowledge_space_id","status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_conversation_position_unique" ON "messages" USING btree ("conversation_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_conversation_hash_unique" ON "messages" USING btree ("conversation_id","content_hash");--> statement-breakpoint
CREATE INDEX "messages_conversation_created_idx" ON "messages" USING btree ("conversation_id","created_at");--> statement-breakpoint
CREATE INDEX "notes_space_updated_idx" ON "notes" USING btree ("knowledge_space_id","updated_at");--> statement-breakpoint
CREATE INDEX "notes_concept_idx" ON "notes" USING btree ("concept_id");--> statement-breakpoint
CREATE UNIQUE INDEX "relationships_space_edge_unique" ON "relationships" USING btree ("knowledge_space_id","source_concept_id","target_concept_id","relationship_type");--> statement-breakpoint
CREATE INDEX "relationships_source_idx" ON "relationships" USING btree ("source_concept_id","status");--> statement-breakpoint
CREATE INDEX "relationships_target_idx" ON "relationships" USING btree ("target_concept_id","status");--> statement-breakpoint
CREATE INDEX "revisions_entity_timeline_idx" ON "revisions" USING btree ("workspace_id","entity_type","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "sources_concept_idx" ON "sources" USING btree ("concept_id");--> statement-breakpoint
CREATE INDEX "sources_claim_idx" ON "sources" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "sources_conversation_range_idx" ON "sources" USING btree ("conversation_id","start_position","end_position");--> statement-breakpoint
CREATE INDEX "tasks_space_status_idx" ON "tasks" USING btree ("knowledge_space_id","status","created_at");--> statement-breakpoint
CREATE INDEX "tasks_concept_idx" ON "tasks" USING btree ("concept_id");--> statement-breakpoint
CREATE UNIQUE INDEX "topics_space_normalized_title_unique" ON "topics" USING btree ("knowledge_space_id","normalized_title");--> statement-breakpoint
CREATE INDEX "topics_space_created_idx" ON "topics" USING btree ("knowledge_space_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree (lower("email"));--> statement-breakpoint
CREATE INDEX "workspaces_owner_idx" ON "workspaces" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_owner_name_unique" ON "workspaces" USING btree ("owner_id",lower("name"));