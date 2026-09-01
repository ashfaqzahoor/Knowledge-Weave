import {
  AuthRepository,
  ClaimConflictService,
  ImportRepository,
  KnowledgeInboxService,
  LearningRepository,
  KnowledgeQueryRepository,
  PersonalContentRepository,
  SearchRepository,
  WorkspaceRepository,
  type Database,
} from "@conversation-knowledge/database";
import { createReasoningProvider } from "@conversation-knowledge/knowledge-engine";
import type { Environment } from "../config/env.js";
import { FileImportService } from "./file-import-service.js";
import { GuestImportService } from "./guest-import-service.js";
import { KnowledgeSearchService } from "./knowledge-search-service.js";
import { SharedLinkImportService } from "./shared-link-import-service.js";

export interface ApiServices {
  auth: AuthRepository;
  workspaces: WorkspaceRepository;
  knowledge: KnowledgeQueryRepository;
  search: KnowledgeSearchService;
  content: PersonalContentRepository;
  inbox: KnowledgeInboxService;
  conflicts: ClaimConflictService;
  learning: LearningRepository;
  imports: FileImportService;
  urlImports: SharedLinkImportService;
  guestImports: GuestImportService;
}

export function createApiServices(database: Database, environment: Environment): ApiServices {
  const importRepository = new ImportRepository(database);
  const searchRepository = new SearchRepository(database);
  const reasoningProvider = createReasoningProvider({
    mode: environment.REASONING_PROVIDER,
    ollamaBaseUrl: environment.OLLAMA_BASE_URL,
    ollamaModel: environment.OLLAMA_MODEL,
    ollamaTimeoutMs: environment.OLLAMA_TIMEOUT_MS,
  });
  return {
    auth: new AuthRepository(database),
    workspaces: new WorkspaceRepository(database),
    knowledge: new KnowledgeQueryRepository(database),
    search: new KnowledgeSearchService(searchRepository),
    content: new PersonalContentRepository(database),
    inbox: new KnowledgeInboxService(database),
    conflicts: new ClaimConflictService(database),
    learning: new LearningRepository(database),
    imports: new FileImportService(
      importRepository,
      reasoningProvider,
      environment.REASONING_MAX_AMBIGUOUS_CASES,
    ),
    urlImports: new SharedLinkImportService(
      importRepository,
      undefined,
      reasoningProvider,
      environment.REASONING_MAX_AMBIGUOUS_CASES,
    ),
    guestImports: new GuestImportService(),
  };
}
