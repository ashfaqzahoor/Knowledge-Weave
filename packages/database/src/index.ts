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
  planIncrementalImport,
  type ConversationImportDelta,
  type ImportMessageCheckpoint,
  type IncomingConversationCheckpoint,
  type IncrementalImportPlan,
  type IncrementalProvider,
  type StoredConversationCheckpoint,
} from "./domain/incremental-import.js";
export {
  planKnowledgeReview,
  type AcceptedReviewEffect,
  type KnowledgeReviewPlan,
  type ReviewableSuggestion,
  type ReviewableSuggestionType,
} from "./domain/knowledge-review.js";
export { ConceptRepository, type CreateConceptInput } from "./repositories/concept-repository.js";
export {
  AuthRepository,
  type AuthenticatedSession,
  type CreateUserInput,
} from "./repositories/auth-repository.js";
export {
  EmbeddingRepository,
  type ConceptSimilarityResult,
  type MessageSimilarityResult,
  type SaveConceptEmbeddingInput,
  type SaveMessageEmbeddingInput,
} from "./repositories/embedding-repository.js";
export {
  PersonalContentRepository,
  type CreateNoteInput,
  type CreateTaskInput,
} from "./repositories/personal-content-repository.js";
export {
  ConversationRepository,
  type AppendMessageInput,
} from "./repositories/conversation-repository.js";
export {
  KnowledgeQueryRepository,
  type ConversationDetailRecord,
  type ConceptDetailRecord,
  type ConceptSourceRecord,
  type InboxSuggestionRecord,
  type ConflictReviewRecord,
  type KnowledgeOverviewRecord,
  type TreeConceptRecord,
} from "./repositories/knowledge-query-repository.js";
export {
  mergeSearchCandidates,
  SearchRepository,
  type SearchCandidate,
  type SearchInput,
  type SearchKind,
  type SearchMatchType,
  type SearchMode,
  type SearchProvider,
  type SearchRecord,
  type SearchRepositoryResult,
  type SearchScope,
  type SearchSourceRecord,
} from "./repositories/search-repository.js";
export {
  ImportRepository,
  type CompletedImport,
  type PersistImportConcept,
  type PersistImportClaim,
  type PersistImportConflict,
  type PersistImportConversation,
  type PersistImportDecision,
  type PersistImportSuggestion,
  type PersistProcessedImportInput,
  type TouchImportConversation,
} from "./repositories/import-repository.js";
export {
  WorkspaceRepository,
  type CreateKnowledgeSpaceInput,
  type CreateWorkspaceInput,
} from "./repositories/workspace-repository.js";
export {
  LearningRepository,
  type LearningOverviewRecord,
} from "./repositories/learning-repository.js";
export {
  AskKnowledgeRepository,
  type AskConceptRecord,
  type AskContextInput,
  type AskContextResult,
  type AskMessageRecord,
} from "./repositories/ask-repository.js";
export { DecisionRepository } from "./repositories/decision-repository.js";
export {
  KnowledgeInboxService,
  type CreateKnowledgeSuggestionInput,
  type EditKnowledgeSuggestionInput,
  type ReviewKnowledgeSuggestionInput,
} from "./services/knowledge-inbox-service.js";
export { ClaimConflictService } from "./services/claim-conflict-service.js";
export * from "./schema/index.js";
