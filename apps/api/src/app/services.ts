import {
  AuthRepository,
  ImportRepository,
  KnowledgeInboxService,
  KnowledgeQueryRepository,
  PersonalContentRepository,
  WorkspaceRepository,
  type Database,
} from "@conversation-knowledge/database";
import { FileImportService } from "./file-import-service.js";

export interface ApiServices {
  auth: AuthRepository;
  workspaces: WorkspaceRepository;
  knowledge: KnowledgeQueryRepository;
  content: PersonalContentRepository;
  inbox: KnowledgeInboxService;
  imports: FileImportService;
}

export function createApiServices(database: Database): ApiServices {
  return {
    auth: new AuthRepository(database),
    workspaces: new WorkspaceRepository(database),
    knowledge: new KnowledgeQueryRepository(database),
    content: new PersonalContentRepository(database),
    inbox: new KnowledgeInboxService(database),
    imports: new FileImportService(new ImportRepository(database)),
  };
}
