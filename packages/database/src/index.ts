export { createDatabaseClient, type Database, type DatabaseClient } from "./client.js";
export {
  assertConfidence,
  assertDistinctRelationship,
  assertMergeTarget,
  assertMessagePosition,
  assertSourceRange,
  assertSuggestionTransition,
  DomainInvariantError,
  normalizeEntityName,
  type SuggestionStatus,
} from "./domain/invariants.js";
export {
  planKnowledgeReview,
  type AcceptedReviewEffect,
  type KnowledgeReviewPlan,
  type ReviewableSuggestion,
  type ReviewableSuggestionType,
} from "./domain/knowledge-review.js";
export { ConceptRepository, type CreateConceptInput } from "./repositories/concept-repository.js";
export {
  EmbeddingRepository,
  type ConceptSimilarityResult,
  type MessageSimilarityResult,
  type SaveConceptEmbeddingInput,
  type SaveMessageEmbeddingInput,
} from "./repositories/embedding-repository.js";
export {
  ConversationRepository,
  type AppendMessageInput,
} from "./repositories/conversation-repository.js";
export {
  WorkspaceRepository,
  type CreateWorkspaceInput,
} from "./repositories/workspace-repository.js";
export {
  KnowledgeInboxService,
  type CreateKnowledgeSuggestionInput,
  type EditKnowledgeSuggestionInput,
  type ReviewKnowledgeSuggestionInput,
} from "./services/knowledge-inbox-service.js";
export * from "./schema/index.js";
