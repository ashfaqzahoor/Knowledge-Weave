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
import { GuestImportService } from "./guest-import-service.js";
import { SharedLinkImportService } from "./shared-link-import-service.js";

export interface ApiServices {
  auth: AuthRepository;
  workspaces: WorkspaceRepository;
  knowledge: KnowledgeQueryRepository;
  content: PersonalContentRepository;
  inbox: KnowledgeInboxService;
  imports: FileImportService;
  urlImports: SharedLinkImportService;
  guestImports: GuestImportService;
}

export function createApiServices(database: Database): ApiServices {
  const importRepository = new ImportRepository(database);
  return {
    auth: new AuthRepository(database),
    workspaces: new WorkspaceRepository(database),
    knowledge: new KnowledgeQueryRepository(database),
    content: new PersonalContentRepository(database),
    inbox: new KnowledgeInboxService(database),
    imports: new FileImportService(importRepository),
    urlImports: new SharedLinkImportService(importRepository),
    guestImports: new GuestImportService(),
  };
}
