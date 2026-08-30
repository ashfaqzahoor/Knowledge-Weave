export const KNOWLEDGE_ENGINE_VERSION = "0.0.0-foundation";

export const pipelineStages = [
  "cleaning",
  "segmentation",
  "extraction",
  "deduplication",
  "relationships",
  "hierarchy",
  "confidence",
  "persistence",
] as const;

export type PipelineStage = (typeof pipelineStages)[number];
