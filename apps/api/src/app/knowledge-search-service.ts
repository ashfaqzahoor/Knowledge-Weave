import type {
  SearchInput,
  SearchRepository,
  SearchRepositoryResult,
  SearchSourceRecord,
} from "@conversation-knowledge/database";
import { embedText, LOCAL_EMBEDDING_MODEL } from "@conversation-knowledge/knowledge-engine";

export type KnowledgeSearchInput = Omit<SearchInput, "embeddingModel" | "queryVector">;

export class KnowledgeSearchService {
  public constructor(private readonly repository: SearchRepository) {}

  public search(
    ownerId: string,
    input: KnowledgeSearchInput,
  ): Promise<SearchRepositoryResult | undefined> {
    if (input.mode === "TEXT") return this.repository.search(ownerId, input);
    const embedding = embedText(input.query);
    return this.repository.search(ownerId, {
      ...input,
      embeddingModel: LOCAL_EMBEDDING_MODEL,
      queryVector: embedding.vector,
    });
  }

  public listSources(
    ownerId: string,
    input: Pick<SearchInput, "knowledgeSpaceId" | "scope" | "provider">,
  ): Promise<SearchSourceRecord[] | undefined> {
    return this.repository.listSources(ownerId, input);
  }
}
