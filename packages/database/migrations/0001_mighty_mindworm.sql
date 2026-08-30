CREATE EXTENSION IF NOT EXISTS vector;--> statement-breakpoint
CREATE TABLE "concept_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"concept_id" uuid NOT NULL,
	"model" varchar(128) NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"embedding" vector(384) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "message_embeddings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"model" varchar(128) NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"embedding" vector(384) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "concept_embeddings" ADD CONSTRAINT "concept_embeddings_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "message_embeddings" ADD CONSTRAINT "message_embeddings_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "concept_embeddings_concept_model_unique" ON "concept_embeddings" USING btree ("concept_id","model");--> statement-breakpoint
CREATE INDEX "concept_embeddings_cosine_idx" ON "concept_embeddings" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE UNIQUE INDEX "message_embeddings_message_model_unique" ON "message_embeddings" USING btree ("message_id","model");--> statement-breakpoint
CREATE INDEX "message_embeddings_cosine_idx" ON "message_embeddings" USING hnsw ("embedding" vector_cosine_ops);
