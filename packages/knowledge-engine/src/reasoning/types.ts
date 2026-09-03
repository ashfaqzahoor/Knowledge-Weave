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

export const askQuestionInputSchema = z
  .object({
    question: z.string().trim().min(1).max(1000),
    concepts: z
      .array(
        z
          .object({
            id: z.string().min(1).max(200),
            name: z.string().min(1).max(240),
            description: z.string().max(4000).optional(),
            sourceCount: z.number().int().min(0),
          })
          .strict(),
      )
      .max(30),
    evidence: z
      .array(
        z
          .object({
            conversationTitle: z.string().max(300).optional(),
            content: z.string().max(4000),
            position: z.number().int().min(0),
          })
          .strict(),
      )
      .max(30),
  })
  .strict();

export const askQuestionResultSchema = z
  .object({
    answer: z.string().trim().min(1).max(5000),
    coveredConceptNames: z.array(z.string().trim().min(1).max(240)).max(30),
    inferredGaps: z
      .array(
        z
          .object({
            topic: z.string().trim().min(1).max(240),
            explanation: z.string().trim().min(1).max(1000),
          })
          .strict(),
      )
      .max(10),
  })
  .strict();

export type ReasoningProviderKind = z.infer<typeof reasoningProviderKindSchema>;
export type ConceptComparisonInput = z.infer<typeof conceptComparisonInputSchema>;
export type ConceptComparison = z.infer<typeof conceptComparisonSchema>;
export type RelationshipClassificationInput = z.infer<typeof relationshipClassificationInputSchema>;
export type RelationshipClassification = z.infer<typeof relationshipClassificationSchema>;
export type AskQuestionInput = z.infer<typeof askQuestionInputSchema>;
export type AskQuestionResult = z.infer<typeof askQuestionResultSchema>;

export interface ReasoningProvider {
  readonly kind: ReasoningProviderKind;
  compareConcepts(input: ConceptComparisonInput): Promise<ConceptComparison | undefined>;
  classifyRelationship(
    input: RelationshipClassificationInput,
  ): Promise<RelationshipClassification | undefined>;
  answerQuestion?(input: AskQuestionInput): Promise<AskQuestionResult | undefined>;
}
