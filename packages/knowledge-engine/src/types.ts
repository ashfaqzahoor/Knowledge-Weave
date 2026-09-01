import type { ConversationProvider } from "@conversation-knowledge/importers";

export type PipelineStage =
  | "segmentation"
  | "concept-candidates"
  | "similarities"
  | "duplicate-candidates"
  | "relationships"
  | "hierarchy-candidates"
  | "claims"
  | "conflict-candidates";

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

export type ClaimModality = "ABSOLUTE" | "RECOMMENDATION" | "ASSERTION";
export type ClaimPolarity = "POSITIVE" | "NEGATIVE";

export interface ComparableClaim {
  id: string;
  conceptKey: string;
  statement: string;
  normalizedStatement: string;
  confidence: number;
}

export interface KnowledgeClaim extends ComparableClaim {
  conceptId: string;
  modality: ClaimModality;
  polarity: ClaimPolarity;
  signals: readonly string[];
  source: EngineSourceReference;
}

export interface ClaimSimilarityRecord {
  leftClaimId: string;
  rightClaimId: string;
  score: number;
  signals: readonly string[];
}

export interface PotentialConflictCandidate {
  leftClaimId: string;
  rightClaimId: string;
  confidence: number;
  rationale: string;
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
  claims: readonly KnowledgeClaim[];
  claimSimilarities: readonly ClaimSimilarityRecord[];
  conflictCandidates: readonly PotentialConflictCandidate[];
}

export interface LocalEmbedding {
  model: string;
  dimensions: number;
  contentHash: string;
  vector: readonly number[];
}

export interface ConceptEmbeddingRecord {
  conceptId: string;
  text: string;
  embedding: LocalEmbedding;
}

export interface MessageEmbeddingRecord {
  id: string;
  conversationExternalId: string;
  conversationTitle?: string;
  messageExternalId?: string;
  messageIndex: number;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  contentHash: string;
  embedding: LocalEmbedding;
}

export interface RankedConcept {
  concept: KnowledgeConcept;
  score: number;
  signals: readonly string[];
}

export interface RankedMessage {
  message: MessageEmbeddingRecord;
  score: number;
}

export interface RetrievalEvaluationMetrics {
  conceptRecallAtK: number;
  duplicateRecallAtK: number;
  parentRecallAtK: number;
  messageRecallAtK: number;
  meanReciprocalRank: number;
}

export interface RetrievalEvaluationCases {
  relatedConcepts: readonly {
    queryConceptId: string;
    expectedConceptId: string;
    topK: number;
  }[];
  duplicates: readonly {
    query: string;
    expectedConceptId: string;
    topK: number;
  }[];
  parents: readonly {
    queryConceptId: string;
    expectedParentConceptId: string;
    topK: number;
  }[];
  messages: readonly {
    query: string;
    expectedConversationExternalId: string;
    topK: number;
  }[];
}

export type KnowledgeSuggestionType =
  "NEW_CONCEPT" | "MERGE_CONCEPT" | "MOVE_CONCEPT" | "NEW_RELATIONSHIP";

export type ConfidenceRecommendation = "AUTO_ACCEPT" | "REVIEW" | "IGNORE";

export interface ConfidencePolicy {
  autoAcceptMinimum: number;
  reviewMinimum: number;
  autoAcceptTypes: readonly KnowledgeSuggestionType[];
}

export interface KnowledgeSuggestionDraft {
  id: string;
  type: KnowledgeSuggestionType;
  subjectConceptId: string;
  candidateConceptId?: string;
  confidence: number;
  recommendation: ConfidenceRecommendation;
  rationale: string;
  signals: readonly string[];
  sources: readonly EngineSourceReference[];
  payload: Readonly<Record<string, unknown>>;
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
