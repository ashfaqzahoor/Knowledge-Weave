import {
  ConversationProvider,
  importConversationFile,
  importSharedConversation,
  type NormalizedConversation,
  type SharedConversationDependencies,
} from "@conversation-knowledge/importers";
import {
  generateKnowledgeSuggestions,
  runKnowledgeEngine,
  type EngineSourceReference,
  type KnowledgeEngineResult,
} from "@conversation-knowledge/knowledge-engine";
import type {
  ConceptDetailView,
  ConceptSourceView,
  GuestImportView,
  InboxSuggestionView,
  KnowledgeTreeNode,
  SearchResultView,
} from "@conversation-knowledge/shared";

const roleMap = {
  user: "USER",
  assistant: "ASSISTANT",
  system: "SYSTEM",
  tool: "TOOL",
} as const;

function sourceId(conceptId: string, source: EngineSourceReference): string {
  return [
    conceptId,
    source.conversationExternalId,
    source.messageStart ?? "metadata",
    source.messageEnd ?? "metadata",
  ].join(":");
}

function sourcesForConcept(
  conceptId: string,
  sources: readonly EngineSourceReference[],
  conversations: readonly NormalizedConversation[],
): ConceptSourceView[] {
  return sources.flatMap((source) => {
    const conversation = conversations.find(
      (candidate) => candidate.externalId === source.conversationExternalId,
    );
    if (conversation === undefined || source.origin !== "messages") return [];
    const startPosition = source.messageStart ?? 0;
    const endPosition = source.messageEnd ?? startPosition;
    return [
      {
        id: sourceId(conceptId, source),
        provider: source.provider,
        conversationId: source.conversationExternalId,
        ...(source.conversationTitle === undefined
          ? {}
          : { conversationTitle: source.conversationTitle }),
        ...(source.sourceUrl === undefined ? {} : { sourceUrl: source.sourceUrl }),
        startPosition,
        endPosition,
        messages: conversation.messages
          .filter((message) => message.index >= startPosition && message.index <= endPosition)
          .map((message) => ({
            id: message.externalId ?? `${conversation.externalId}:${message.index}`,
            position: message.index,
            role: roleMap[message.role],
            content: message.content,
          })),
      },
    ];
  });
}

function chooseParents(result: KnowledgeEngineResult): Map<string, string> {
  const chosen = new Map<string, string>();
  const ranked = result.hierarchyCandidates.toSorted(
    (left, right) =>
      right.confidence - left.confidence ||
      left.conceptId.localeCompare(right.conceptId) ||
      left.parentConceptId.localeCompare(right.parentConceptId),
  );
  for (const candidate of ranked) {
    if (candidate.confidence < 0.5 || chosen.has(candidate.conceptId)) continue;
    let ancestor: string | undefined = candidate.parentConceptId;
    let cyclic = false;
    const visited = new Set<string>();
    while (ancestor !== undefined && !visited.has(ancestor)) {
      if (ancestor === candidate.conceptId) {
        cyclic = true;
        break;
      }
      visited.add(ancestor);
      ancestor = chosen.get(ancestor);
    }
    if (!cyclic) chosen.set(candidate.conceptId, candidate.parentConceptId);
  }
  return chosen;
}

function buildAnalysis(
  conversations: readonly NormalizedConversation[],
): GuestImportView["analysis"] {
  const result = runKnowledgeEngine(conversations);
  const drafts = generateKnowledgeSuggestions(result);
  const conceptsById = new Map(result.concepts.map((concept) => [concept.id, concept]));
  const confidenceByConcept = new Map(
    drafts
      .filter((draft) => draft.type === "NEW_CONCEPT")
      .map((draft) => [draft.subjectConceptId, draft.confidence]),
  );
  const parents = chooseParents(result);
  const nodes: KnowledgeTreeNode[] = result.concepts.map((concept) => ({
    id: concept.id,
    name: concept.name,
    ...(concept.aliases.length === 0
      ? {}
      : { description: `Also found as ${concept.aliases.join(", ")}.` }),
    confidence: confidenceByConcept.get(concept.id) ?? 0.65,
    parentIds: parents.has(concept.id) ? [parents.get(concept.id) as string] : [],
    sourceCount: concept.sources.filter((source) => source.origin === "messages").length,
  }));
  const concepts: ConceptDetailView[] = result.concepts.map((concept) => ({
    id: concept.id,
    name: concept.name,
    ...(concept.aliases.length === 0
      ? {}
      : { description: `Also found as ${concept.aliases.join(", ")}.` }),
    confidence: confidenceByConcept.get(concept.id) ?? 0.65,
    status: "ACTIVE",
    relationships: result.relationships.flatMap((relationship, index) => {
      if (
        relationship.sourceConceptId !== concept.id &&
        relationship.targetConceptId !== concept.id
      ) {
        return [];
      }
      const outgoing = relationship.sourceConceptId === concept.id;
      const otherId = outgoing ? relationship.targetConceptId : relationship.sourceConceptId;
      const other = conceptsById.get(otherId);
      if (other === undefined) return [];
      return [
        {
          id: `guest-relationship:${index}:${concept.id}`,
          direction: outgoing ? ("OUTGOING" as const) : ("INCOMING" as const),
          type: relationship.type,
          conceptId: other.id,
          conceptName: other.name,
          confidence: relationship.confidence,
        },
      ];
    }),
    sources: sourcesForConcept(concept.id, concept.sources, conversations),
  }));
  const createdAt = new Date().toISOString();
  const suggestions: InboxSuggestionView[] = drafts
    .filter((draft) => draft.recommendation === "REVIEW")
    .map((draft) => {
      const subject = conceptsById.get(draft.subjectConceptId);
      const candidate =
        draft.candidateConceptId === undefined
          ? undefined
          : conceptsById.get(draft.candidateConceptId);
      return {
        id: draft.id,
        type: draft.type,
        confidence: draft.confidence,
        rationale: draft.rationale,
        ...(subject === undefined ? {} : { subject: { id: subject.id, name: subject.name } }),
        ...(candidate === undefined
          ? {}
          : { candidate: { id: candidate.id, name: candidate.name } }),
        payload: { ...draft.payload },
        createdAt,
      };
    });
  const messages: SearchResultView[] = conversations.flatMap((conversation) =>
    conversation.messages.map((message) => ({
      id: message.externalId ?? `${conversation.externalId}:${message.index}`,
      kind: "MESSAGE" as const,
      title: conversation.title ?? `${conversation.provider} conversation`,
      excerpt: message.content,
      provider: conversation.provider,
      conversationId: conversation.externalId,
      messagePosition: message.index,
    })),
  );
  return { nodes, concepts, suggestions, messages };
}

function providerFor(conversations: readonly NormalizedConversation[]): ConversationProvider {
  const providers = new Set(conversations.map((conversation) => conversation.provider));
  return providers.size === 1
    ? ([...providers][0] ?? ConversationProvider.Other)
    : ConversationProvider.Other;
}

export class GuestImportService {
  public constructor(private readonly sharedDependencies?: SharedConversationDependencies) {}

  public async importFile(input: {
    fileName: string;
    mediaType?: string;
    provider?: ConversationProvider;
    bytes: Uint8Array;
  }): Promise<GuestImportView> {
    const normalized = await importConversationFile(input);
    const analysis = buildAnalysis(normalized.conversations);
    const messageCount = normalized.conversations.reduce(
      (total, conversation) => total + conversation.messages.length,
      0,
    );
    return {
      kind: "FILE",
      provider: providerFor(normalized.conversations),
      sourceLabel: normalized.fileName,
      format: normalized.format,
      ...(normalized.conversations.length === 1 && normalized.conversations[0]?.title !== undefined
        ? { title: normalized.conversations[0].title }
        : {}),
      messageCount,
      conceptCount: analysis.nodes.length,
      suggestionCount: analysis.suggestions.length,
      analysis,
    };
  }

  public async importUrl(url: string): Promise<GuestImportView> {
    const conversation = await importSharedConversation(url, this.sharedDependencies);
    const analysis = buildAnalysis([conversation]);
    return {
      kind: "URL",
      provider: conversation.provider,
      sourceLabel: conversation.sourceUrl ?? url,
      ...(conversation.title === undefined ? {} : { title: conversation.title }),
      messageCount: conversation.messages.length,
      conceptCount: analysis.nodes.length,
      suggestionCount: analysis.suggestions.length,
      analysis,
    };
  }
}
