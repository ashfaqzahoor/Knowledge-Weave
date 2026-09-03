import type { AskContextInput, AskKnowledgeRepository } from "@conversation-knowledge/database";
import {
  embedText,
  LOCAL_EMBEDDING_MODEL,
  synthesizeKnowledgeAnswer,
  type ReasoningProvider,
} from "@conversation-knowledge/knowledge-engine";
import type { AskKnowledgeResponseView } from "@conversation-knowledge/shared";

export type KnowledgeAskInput = Omit<AskContextInput, "embeddingModel" | "queryVector">;

export class KnowledgeAskService {
  public constructor(
    private readonly repository: AskKnowledgeRepository,
    private readonly reasoningProvider?: ReasoningProvider,
  ) {}

  public async ask(
    ownerId: string,
    input: KnowledgeAskInput,
  ): Promise<AskKnowledgeResponseView | undefined> {
    const mode = input.mode ?? "HYBRID";
    let queryVector: readonly number[] | undefined;
    let embeddingModel: string | undefined;

    if (mode !== "TEXT") {
      const embedding = embedText(input.question);
      queryVector = embedding.vector;
      embeddingModel = LOCAL_EMBEDDING_MODEL;
    }

    const context = await this.repository.getContext(ownerId, {
      ...input,
      queryVector,
      embeddingModel,
    });

    if (context === undefined) return undefined;

    const synthesized = await synthesizeKnowledgeAnswer({
      question: input.question,
      concepts: context.concepts,
      messages: context.messages,
      reasoningProvider: this.reasoningProvider,
    });

    return {
      question: synthesized.question,
      answer: synthesized.answer,
      mode: synthesized.mode,
      coveredConcepts: synthesized.coveredConcepts,
      sources: synthesized.sources,
      evidenceQuotes: synthesized.evidenceQuotes,
      gaps: synthesized.gaps,
    };
  }
}
