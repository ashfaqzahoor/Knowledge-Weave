import type { ConversationProvider } from "@conversation-knowledge/importers";

export type PipelineStage =
  | "segmentation"
  | "concept-candidates"
  | "similarities"
  | "duplicate-candidates"
  | "relationships"
  | "hierarchy-candidates";

export interface EngineSourceReference {
  origin: "messages" | "conversation-metadata";
  provider: ConversationProvider;
  conversationExternalId: string;
  conversationTitle?: string;
  sourceUrl?: string;
  messageStart?: number;
  messageEnd?: number;
  messageHashes: readonly string[];
  extractorVersion: string;
}

export interface KnowledgeSegment {
  id: string;
  conversationExternalId: string;
  ordinal: number;
  messageStart: number;
  messageEnd: number;
  text: string;
  terms: readonly string[];
  source: EngineSourceReference;
}

export interface ConceptCandidate {
  id: string;
  name: string;
  normalizedName: string;
  aliases: readonly string[];
  score: number;
  signals: readonly string[];
  sources: readonly EngineSourceReference[];
}

export interface SimilarityRecord {
  leftCandidateId: string;
  rightCandidateId: string;
  score: number;
  signals: readonly string[];
}

export interface DuplicateCandidate {
  leftCandidateId: string;
  rightCandidateId: string;
  confidence: number;
  recommendation: "MERGE" | "REVIEW";
  signals: readonly string[];
}

export interface KnowledgeConcept {
  id: string;
  name: string;
  normalizedName: string;
  aliases: readonly string[];
  sources: readonly EngineSourceReference[];
  candidateIds: readonly string[];
}

export interface KnowledgeRelationship {
  sourceConceptId: string;
  targetConceptId: string;
  type: "RELATED_TO";
  confidence: number;
  sources: readonly EngineSourceReference[];
  signals: readonly string[];
}

export interface HierarchyCandidate {
  conceptId: string;
  parentConceptId: string;
  confidence: number;
  sources: readonly EngineSourceReference[];
  signals: readonly string[];
}

export interface KnowledgeEngineResult {
  engineVersion: string;
  segments: readonly KnowledgeSegment[];
  conceptCandidates: readonly ConceptCandidate[];
  similarities: readonly SimilarityRecord[];
  duplicateCandidates: readonly DuplicateCandidate[];
  concepts: readonly KnowledgeConcept[];
  relationships: readonly KnowledgeRelationship[];
  hierarchyCandidates: readonly HierarchyCandidate[];
}

export interface GoldenKnowledgeFixture {
  concepts: readonly {
    id: string;
    name: string;
    aliases?: readonly string[];
  }[];
  relationships: readonly {
    source: string;
    target: string;
    type: string;
  }[];
  duplicateExpectations: readonly (
    | {
        canonicalConcept: string;
        phrases: readonly string[];
        mustMerge: true;
      }
    | {
        concepts: readonly string[];
        mustMerge: false;
        reason: string;
      }
  )[];
}

export interface EngineMetrics {
  expectedConcepts: number;
  producedConcepts: number;
  matchedConcepts: number;
  conceptPrecision: number;
  conceptRecall: number;
  duplicateMergeRecall: number;
  falseMergeRate: number;
  relationshipRecall: number;
  sourceTraceabilityCompleteness: number;
}
