import {
  AuthRepository,
  KnowledgeInboxService,
  KnowledgeQueryRepository,
  PersonalContentRepository,
  WorkspaceRepository,
  type Database,
} from "@conversation-knowledge/database";

export interface ApiServices {
  auth: AuthRepository;
  workspaces: WorkspaceRepository;
  knowledge: KnowledgeQueryRepository;
  content: PersonalContentRepository;
  inbox: KnowledgeInboxService;
}

export function createApiServices(database: Database): ApiServices {
  return {
    auth: new AuthRepository(database),
    workspaces: new WorkspaceRepository(database),
    knowledge: new KnowledgeQueryRepository(database),
    content: new PersonalContentRepository(database),
    inbox: new KnowledgeInboxService(database),
  };
}
