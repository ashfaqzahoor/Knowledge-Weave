ALTER TABLE "conflicts" ADD COLUMN "rationale" text NOT NULL DEFAULT 'Potential contradiction detected from source-backed claims.';--> statement-breakpoint
ALTER TABLE "conflicts" ADD COLUMN "signals" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "conflicts" ALTER COLUMN "rationale" DROP DEFAULT;--> statement-breakpoint
CREATE UNIQUE INDEX "claims_concept_statement_unique" ON "claims" USING btree ("concept_id","normalized_statement");
