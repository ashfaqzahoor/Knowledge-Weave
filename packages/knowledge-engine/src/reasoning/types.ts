import { z } from "zod";

export const reasoningProviderKindSchema = z.enum(["disabled", "deterministic", "ollama"]);

const conceptReferenceSchema = z
  .object({
    id: z.string().min(1).max(200),
    name: z.string().min(1).max(240),
    aliases: z.array(z.string().min(1).max(240)).max(24),
  })
  .strict();

export const conceptComparisonInputSchema = z
  .object({
    left: conceptReferenceSchema,
    right: conceptReferenceSchema,
    similarityScore: z.number().finite().min(0).max(1),
    signals: z.array(z.string().min(1).max(160)).max(24),
  })
  .strict();

export const conceptComparisonSchema = z
  .object({
    verdict: z.enum(["SAME", "RELATED", "DISTINCT"]),
    confidence: z.number().finite().min(0).max(1),
    rationale: z.string().trim().min(1).max(600),
  })
  .strict();

export const relationshipClassificationInputSchema = z
  .object({
    source: conceptReferenceSchema,
    target: conceptReferenceSchema,
    expectedType: z.enum(["PART_OF", "RELATED_TO"]),
    deterministicConfidence: z.number().finite().min(0).max(1),
    signals: z.array(z.string().min(1).max(160)).max(24),
  })
  .strict();

export const relationshipClassificationSchema = z
  .object({
    type: z.enum(["PART_OF", "RELATED_TO", "DEPENDS_ON", "CONTRADICTS", "NONE"]),
    confidence: z.number().finite().min(0).max(1),
    rationale: z.string().trim().min(1).max(600),
  })
  .strict();

export type ReasoningProviderKind = z.infer<typeof reasoningProviderKindSchema>;
export type ConceptComparisonInput = z.infer<typeof conceptComparisonInputSchema>;
export type ConceptComparison = z.infer<typeof conceptComparisonSchema>;
export type RelationshipClassificationInput = z.infer<typeof relationshipClassificationInputSchema>;
export type RelationshipClassification = z.infer<typeof relationshipClassificationSchema>;

export interface ReasoningProvider {
  readonly kind: ReasoningProviderKind;
  compareConcepts(input: ConceptComparisonInput): Promise<ConceptComparison | undefined>;
  classifyRelationship(
    input: RelationshipClassificationInput,
  ): Promise<RelationshipClassification | undefined>;
}
