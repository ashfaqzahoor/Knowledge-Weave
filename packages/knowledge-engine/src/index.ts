export { KNOWLEDGE_ENGINE_VERSION } from "./version.js";

export const pipelineStages = [
  "segmentation",
  "concept-candidates",
  "similarities",
  "duplicate-candidates",
  "relationships",
  "hierarchy-candidates",
] as const;

export type { NormalizedConversation, NormalizedMessage } from "@conversation-knowledge/importers";
export { evaluateKnowledgeResult } from "./evaluation/evaluate.js";
export { evaluateRetrieval } from "./evaluation/evaluate-retrieval.js";
export {
  cosineSimilarity,
  embedText,
  LOCAL_EMBEDDING_DIMENSIONS,
  LOCAL_EMBEDDING_MODEL,
} from "./embeddings/local-embedding.js";
export { runKnowledgeEngine } from "./pipeline/run-engine.js";
export {
  createKnowledgeRetrievalIndex,
  KnowledgeRetrievalIndex,
} from "./retrieval/knowledge-retrieval-index.js";
export { normalizeConceptName } from "./text/terms.js";
export type {
  ConceptCandidate,
  ConceptEmbeddingRecord,
  DuplicateCandidate,
  EngineMetrics,
  EngineSourceReference,
  GoldenKnowledgeFixture,
  HierarchyCandidate,
  KnowledgeConcept,
  KnowledgeEngineResult,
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
} from "./types.js";
