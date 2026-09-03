CREATE TABLE "decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"knowledge_space_id" uuid NOT NULL,
	"concept_id" uuid,
	"conversation_id" uuid NOT NULL,
	"title" text NOT NULL,
	"rationale" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"alternatives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" real NOT NULL,
	"message_position" integer DEFAULT 0 NOT NULL,
	"status" varchar(50) DEFAULT 'RECORDED' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "decisions_title_not_blank" CHECK (length(btrim("decisions"."title")) > 0),
	CONSTRAINT "decisions_confidence_range" CHECK ("decisions"."confidence" >= 0 and "decisions"."confidence" <= 1)
);
--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_knowledge_space_id_knowledge_spaces_id_fk" FOREIGN KEY ("knowledge_space_id") REFERENCES "public"."knowledge_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_concept_id_concepts_id_fk" FOREIGN KEY ("concept_id") REFERENCES "public"."concepts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decisions_space_idx" ON "decisions" USING btree ("knowledge_space_id","created_at");--> statement-breakpoint
CREATE INDEX "decisions_concept_idx" ON "decisions" USING btree ("concept_id");--> statement-breakpoint
CREATE INDEX "decisions_conversation_idx" ON "decisions" USING btree ("conversation_id");