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
export { runKnowledgeEngine } from "./pipeline/run-engine.js";
export { normalizeConceptName } from "./text/terms.js";
export type {
  ConceptCandidate,
  DuplicateCandidate,
  EngineMetrics,
  EngineSourceReference,
  GoldenKnowledgeFixture,
  HierarchyCandidate,
  KnowledgeConcept,
  KnowledgeEngineResult,
  KnowledgeRelationship,
  KnowledgeSegment,
  PipelineStage,
  SimilarityRecord,
} from "./types.js";
