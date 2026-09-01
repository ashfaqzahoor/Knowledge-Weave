import type { NormalizedConversation } from "@conversation-knowledge/importers";

import { stableId, termSet } from "../text/terms.js";
import type {
  ClaimModality,
  ClaimPolarity,
  EngineSourceReference,
  KnowledgeClaim,
  KnowledgeConcept,
} from "../types.js";

const DECLARATIVE_CUE =
  /\b(?:am|are|becomes?|can|cannot|contains?|depends?|does|has|have|is|may|must|needs?|provides?|requires?|should|stores?|supports?|uses?|will)\b/iu;
const REPORTING_PREFIX = /^[^,:;.!?]{1,80}\b(?:argues?|recommends?|says?|states?)\s+(?:that\s+)?/iu;
const ABSOLUTE_CUE = /\b(?:always|cannot|must|never|only)\b/iu;
const RECOMMENDATION_CUE = /\b(?:prefer|recommend|should)\b/iu;
const NEGATION_CUE = /\b(?:cannot|isn['’]t|mustn['’]t|never|no|not|shouldn['’]t|won['’]t)\b/iu;

export function normalizeClaimStatement(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replaceAll(/[’']/gu, "'")
    .replaceAll(/[^\p{L}\p{N}+#.'-]+/gu, " ")
    .replaceAll(/\s+/gu, " ")
    .replace(/[.!]+$/u, "")
    .trim();
}

function sentences(value: string): string[] {
  return [...value.matchAll(/[^.!?\n]+(?:[.!?]+|$)/gu)]
    .map((match) => (match[0] ?? "").trim())
    .filter(Boolean);
}

function claimText(
  sentence: string,
  priorSubject: string | undefined,
): { statement: string; subject?: string } | undefined {
  if (sentence.endsWith("?")) return undefined;
  let stripped = sentence.replace(REPORTING_PREFIX, "").trim();
  if (priorSubject !== undefined && /^(?:it|they|these|those)\b/iu.test(stripped)) {
    stripped = stripped.replace(/^(?:it|they|these|those)\b/iu, priorSubject);
  }
  if (stripped.length < 20 || stripped.length > 600 || !DECLARATIVE_CUE.test(stripped)) {
    return undefined;
  }
  const cue = DECLARATIVE_CUE.exec(stripped);
  const subject = cue === null ? undefined : stripped.slice(0, cue.index).trim();
  return {
    statement: stripped,
    ...(subject === undefined || subject.length === 0 || subject.length > 100 ? {} : { subject }),
  };
}

function sourceFor(
  conversation: NormalizedConversation,
  messageIndex: number,
  messageHash: string,
): EngineSourceReference {
  return {
    origin: "messages",
    provider: conversation.provider,
    conversationExternalId: conversation.externalId,
    ...(conversation.title === undefined ? {} : { conversationTitle: conversation.title }),
    ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
    messageStart: messageIndex,
    messageEnd: messageIndex,
    messageHashes: [messageHash],
    extractorVersion: "deterministic-v0",
  };
}

function conceptFor(
  statement: string,
  conversationId: string,
  messageIndex: number,
  concepts: readonly KnowledgeConcept[],
): KnowledgeConcept | undefined {
  const statementTerms = termSet(statement);
  const firstTerm = [...statementTerms][0];
  return concepts
    .flatMap((concept) => {
      const conceptTerms = termSet([concept.name, ...concept.aliases].join(" "));
      const overlap = [...conceptTerms].filter((term) => statementTerms.has(term)).length;
      const sourceOverlap = concept.sources.some(
        (source) =>
          source.conversationExternalId === conversationId &&
          source.origin === "messages" &&
          (source.messageStart ?? messageIndex) <= messageIndex &&
          (source.messageEnd ?? messageIndex) >= messageIndex,
      );
      const score =
        overlap * 2 +
        (sourceOverlap ? 1 : 0) +
        (firstTerm !== undefined && conceptTerms.has(firstTerm) ? 3 : 0);
      return score === 0 ? [] : [{ concept, score }];
    })
    .sort(
      (left, right) =>
        right.score - left.score ||
        left.concept.normalizedName.localeCompare(right.concept.normalizedName),
    )[0]?.concept;
}

function modality(statement: string): ClaimModality {
  if (ABSOLUTE_CUE.test(statement)) return "ABSOLUTE";
  if (RECOMMENDATION_CUE.test(statement)) return "RECOMMENDATION";
  return "ASSERTION";
}

function polarity(statement: string): ClaimPolarity {
  return NEGATION_CUE.test(statement) ? "NEGATIVE" : "POSITIVE";
}

export function extractClaims(
  conversations: readonly NormalizedConversation[],
  concepts: readonly KnowledgeConcept[],
): KnowledgeClaim[] {
  const claims = new Map<string, KnowledgeClaim>();
  for (const conversation of conversations) {
    for (const message of conversation.messages) {
      if (message.role === "system" || message.role === "tool") continue;
      let priorSubject: string | undefined;
      for (const sentence of sentences(message.content)) {
        const extracted = claimText(sentence, priorSubject);
        if (extracted === undefined) continue;
        priorSubject = extracted.subject ?? priorSubject;
        const concept = conceptFor(
          extracted.statement,
          conversation.externalId,
          message.index,
          concepts,
        );
        if (concept === undefined) continue;
        const normalizedStatement = normalizeClaimStatement(extracted.statement);
        const claimModality = modality(extracted.statement);
        const claimPolarity = polarity(extracted.statement);
        const signals = [
          "declarative-sentence",
          `modality:${claimModality.toLocaleLowerCase("en-US")}`,
          `polarity:${claimPolarity.toLocaleLowerCase("en-US")}`,
        ];
        const identity = [
          concept.normalizedName,
          normalizedStatement,
          conversation.externalId,
          message.index,
        ].join("|");
        const id = stableId("claim", identity);
        claims.set(id, {
          id,
          conceptId: concept.id,
          conceptKey: concept.normalizedName,
          statement: extracted.statement,
          normalizedStatement,
          confidence: claimModality === "ABSOLUTE" ? 0.82 : 0.72,
          modality: claimModality,
          polarity: claimPolarity,
          signals,
          source: sourceFor(conversation, message.index, message.contentHash),
        });
      }
    }
  }
  return [...claims.values()].sort(
    (left, right) =>
      left.conceptKey.localeCompare(right.conceptKey) ||
      left.normalizedStatement.localeCompare(right.normalizedStatement) ||
      left.id.localeCompare(right.id),
  );
}
