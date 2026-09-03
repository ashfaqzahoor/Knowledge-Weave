export { KNOWLEDGE_ENGINE_VERSION } from "./version.js";

export const pipelineStages = [
  "segmentation",
  "concept-candidates",
  "similarities",
  "duplicate-candidates",
  "relationships",
  "hierarchy-candidates",
  "claims",
  "conflict-candidates",
] as const;

export type { NormalizedConversation, NormalizedMessage } from "@conversation-knowledge/importers";
export { evaluateKnowledgeResult } from "./evaluation/evaluate.js";
export { evaluateRetrieval } from "./evaluation/evaluate-retrieval.js";
export {
  DEFAULT_CONFIDENCE_POLICY,
  recommendConfidenceAction,
  validateConfidencePolicy,
} from "./confidence/policy.js";
export {
  cosineSimilarity,
  embedText,
  LOCAL_EMBEDDING_DIMENSIONS,
  LOCAL_EMBEDDING_MODEL,
} from "./embeddings/local-embedding.js";
export { runKnowledgeEngine } from "./pipeline/run-engine.js";
export { compareClaims, detectPotentialConflicts } from "./claims/detect-conflicts.js";
export { extractClaims, normalizeClaimStatement } from "./claims/extract-claims.js";
export {
  extractDecisions,
  type ExtractedDecision,
  type ExtractDecisionsInput,
} from "./decisions/extract-decisions.js";
export { generateKnowledgeSuggestions } from "./suggestions/generate-suggestions.js";
export { createReasoningProvider } from "./reasoning/create-provider.js";
export {
  DeterministicReasoningProvider,
  DisabledReasoningProvider,
} from "./reasoning/deterministic-provider.js";
export { enhanceAmbiguousSuggestions } from "./reasoning/enhance-ambiguous.js";
export { OllamaReasoningProvider, ReasoningProviderError } from "./reasoning/ollama-provider.js";
export {
  createKnowledgeRetrievalIndex,
  KnowledgeRetrievalIndex,
} from "./retrieval/knowledge-retrieval-index.js";
export { normalizeConceptName } from "./text/terms.js";
export type {
  ConceptCandidate,
  ConceptEmbeddingRecord,
  ConfidencePolicy,
  ConfidenceRecommendation,
  DuplicateCandidate,
  EngineMetrics,
  EngineSourceReference,
  GoldenKnowledgeFixture,
  HierarchyCandidate,
  KnowledgeConcept,
  KnowledgeEngineResult,
  KnowledgeSuggestionDraft,
  KnowledgeSuggestionType,
  KnowledgeRelationship,
  KnowledgeSegment,
  LocalEmbedding,
  MessageEmbeddingRecord,
  PipelineStage,
  RankedConcept,
  RankedMessage,
  RetrievalEvaluationCases,
  RetrievalEvaluationMetrics,
  SimilarityRecord,
  ClaimModality,
  ClaimPolarity,
  ClaimSimilarityRecord,
  ComparableClaim,
  KnowledgeClaim,
  PotentialConflictCandidate,
} from "./types.js";
export {
  conceptComparisonInputSchema,
  conceptComparisonSchema,
  reasoningProviderKindSchema,
  relationshipClassificationInputSchema,
  relationshipClassificationSchema,
  type ConceptComparison,
  type ConceptComparisonInput,
  type ReasoningProvider,
  type ReasoningProviderKind,
  type RelationshipClassification,
  type RelationshipClassificationInput,
  type AskQuestionInput,
  type AskQuestionResult,
} from "./reasoning/types.js";
export type {
  ReasoningEnhancementResult,
  ReasoningEnhancementSummary,
} from "./reasoning/enhance-ambiguous.js";
export {
  synthesizeKnowledgeAnswer,
  type RetrievedConceptCandidate,
  type RetrievedMessageCandidate,
  type SynthesizeAnswerInput,
  type SynthesizedKnowledgeAnswer,
} from "./ask/synthesize-answer.js";
