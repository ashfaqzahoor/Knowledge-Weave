export const APP_NAME = "Knowledge Weave";
export const API_VERSION = "v1";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

export interface HealthResponse {
  service: "conversation-knowledge-api";
  status: "ok";
}

export interface CurrentUser {
  id: string;
  email: string;
  displayName?: string;
}

export interface AuthResponse {
  user: CurrentUser;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  description?: string;
  knowledgeSpaceCount: number;
}

export interface KnowledgeSpaceSummary {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  conceptCount: number;
  pendingSuggestionCount: number;
}

export interface KnowledgeTreeNode {
  id: string;
  name: string;
  description?: string;
  confidence: number;
  parentIds: readonly string[];
  sourceCount: number;
}

export interface KnowledgeOverview {
  space: KnowledgeSpaceSummary;
  nodes: readonly KnowledgeTreeNode[];
  noteCount: number;
  openTaskCount: number;
  openConflictCount: number;
}

export interface ConflictReviewView {
  id: string;
  confidence: number;
  rationale: string;
  signals: readonly string[];
  left: ConflictClaimView;
  right: ConflictClaimView;
}

export interface ConflictClaimView {
  id: string;
  statement: string;
  conceptName: string;
  confidence: number;
  conversationId: string;
  conversationTitle?: string;
  position: number;
}

export interface LearningOverviewView {
  progress: {
    conceptCount: number;
    multiSourceConceptCount: number;
    sourceCoveragePercent: number;
    note: string;
  };
  coverage: readonly {
    conceptId: string;
    conceptName: string;
    sourceCount: number;
    firstSeenAt: string;
    lastSeenAt: string;
  }[];
  timeline: readonly {
    occurredAt: string;
    conceptName: string;
    conversationId: string;
    conversationTitle?: string;
    position: number;
  }[];
  gaps: readonly {
    conceptId: string;
    conceptName: string;
    sourceCount: number;
    explanation: string;
  }[];
  recommendations: readonly {
    conceptId: string;
    conceptName: string;
    action: string;
    reason: string;
  }[];
}

export interface ConceptSourceView {
  id: string;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  conversationId: string;
  conversationTitle?: string;
  sourceUrl?: string;
  startPosition: number;
  endPosition: number;
  messages: readonly {
    id: string;
    position: number;
    role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
    content: string;
  }[];
}

export interface ConceptDetailView {
  id: string;
  name: string;
  description?: string;
  confidence: number;
  status: "ACTIVE" | "ARCHIVED" | "MERGED";
  relationships: readonly {
    id: string;
    direction: "OUTGOING" | "INCOMING";
    type: string;
    conceptId: string;
    conceptName: string;
    confidence: number;
  }[];
  sources: readonly ConceptSourceView[];
}

export interface InboxSuggestionView {
  id: string;
  type:
    | "NEW_CONCEPT"
    | "MERGE_CONCEPT"
    | "MOVE_CONCEPT"
    | "NEW_RELATIONSHIP"
    | "POSSIBLE_CONFLICT"
    | "RENAME_CONCEPT";
  confidence: number;
  rationale: string;
  subject?: { id: string; name: string };
  candidate?: { id: string; name: string };
  payload: Readonly<Record<string, unknown>>;
  createdAt: string;
}

export interface NoteView {
  id: string;
  conceptId?: string;
  title?: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface TaskView {
  id: string;
  conceptId?: string;
  title: string;
  description?: string;
  status: "TODO" | "IN_PROGRESS" | "COMPLETED" | "CANCELED";
  generated: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SearchResultView {
  id: string;
  kind: "CONCEPT" | "MESSAGE";
  title: string;
  excerpt: string;
  provider?: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  conceptId?: string;
  conversationId?: string;
  messagePosition?: number;
}

export interface KnowledgeSearchResultView {
  id: string;
  kind: "CONCEPT" | "MESSAGE" | "CONVERSATION";
  title: string;
  excerpt: string;
  knowledgeSpaceId: string;
  knowledgeSpaceName: string;
  score: number;
  matchType: "TEXT" | "SEMANTIC" | "HYBRID";
  provider?: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  conceptId?: string;
  conversationId?: string;
  messagePosition?: number;
  sourceUrl?: string;
}

export interface KnowledgeSearchResponseView {
  query: string;
  mode: "TEXT" | "SEMANTIC" | "HYBRID";
  scope: "SPACE" | "WORKSPACE";
  workspaceId: string;
  results: readonly KnowledgeSearchResultView[];
}

export interface SearchSourceView {
  id: string;
  title: string;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  knowledgeSpaceId: string;
  knowledgeSpaceName: string;
}

export interface ConversationDetailView {
  id: string;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  externalId?: string;
  title?: string;
  sourceUrl?: string;
  messageCount: number;
  focusPosition?: number;
  messages: readonly {
    id: string;
    position: number;
    role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
    content: string;
  }[];
}

export interface FileImportView {
  jobId: string;
  status:
    "PENDING" | "FETCHING" | "PARSING" | "ANALYZING" | "REVIEW_REQUIRED" | "COMPLETED" | "FAILED";
  reused: boolean;
  fileName: string;
  format: "json" | "markdown" | "text";
  messageCount: number;
  processedMessageCount: number;
  newMessageCount: number;
  changedMessageCount: number;
  unchangedMessageCount: number;
  removedMessageCount: number;
  conversationCount?: number;
  conceptCount?: number;
  suggestionCount?: number;
}

export interface UrlImportView {
  jobId: string;
  status: FileImportView["status"];
  reused: boolean;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI";
  sourceUrl: string;
  title?: string;
  messageCount: number;
  processedMessageCount: number;
  newMessageCount: number;
  changedMessageCount: number;
  unchangedMessageCount: number;
  removedMessageCount: number;
  conversationCount?: number;
  conceptCount?: number;
  suggestionCount?: number;
}

export interface GuestImportView {
  kind: "FILE" | "URL";
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  sourceLabel: string;
  title?: string;
  format?: "json" | "markdown" | "text";
  messageCount: number;
  conceptCount: number;
  suggestionCount: number;
  analysis: {
    nodes: readonly KnowledgeTreeNode[];
    concepts: readonly ConceptDetailView[];
    suggestions: readonly InboxSuggestionView[];
    messages: readonly SearchResultView[];
  };
}

export interface AskKnowledgeInputView {
  question: string;
  mode?: "HYBRID" | "TEXT" | "SEMANTIC";
  scope?: "SPACE" | "WORKSPACE";
  limit?: number;
}

export interface AskCoveredConceptView {
  id: string;
  name: string;
  description?: string;
  sourceCount: number;
}

export interface AskSourceView {
  conversationId: string;
  conversationTitle?: string;
  provider: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  position: number;
  excerpt: string;
  sourceUrl?: string;
}

export interface AskEvidenceQuoteView {
  quote: string;
  conceptName?: string;
  conversationId: string;
  conversationTitle?: string;
  position: number;
}

export interface AskKnowledgeGapView {
  topic: string;
  explanation: string;
}

export interface AskKnowledgeResponseView {
  question: string;
  answer: string;
  mode: "deterministic" | "reasoning";
  coveredConcepts: readonly AskCoveredConceptView[];
  sources: readonly AskSourceView[];
  evidenceQuotes: readonly AskEvidenceQuoteView[];
  gaps: readonly AskKnowledgeGapView[];
}

export interface DecisionView {
  id: string;
  knowledgeSpaceId: string;
  conceptId?: string;
  conceptName?: string;
  title: string;
  rationale: readonly string[];
  alternatives: readonly string[];
  confidence: number;
  conversationId: string;
  conversationTitle?: string;
  provider?: "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";
  messagePosition: number;
  status: string;
  createdAt: string;
}

export interface QueryDecisionsInputView {
  query: string;
  limit?: number;
}

export interface QueryDecisionsResponseView {
  query: string;
  answer: string;
  decisions: readonly DecisionView[];
}
