import type { NormalizedConversation } from "@conversation-knowledge/importers";

import { metadataSource, uniqueSources } from "../provenance/sources.js";
import {
  TITLE_NOISE_WORDS,
  normalizeConceptName,
  normalizeToken,
  stableId,
  titleCase,
  tokenize,
} from "../text/terms.js";
import type { ConceptCandidate, EngineSourceReference, KnowledgeSegment } from "../types.js";

interface MutableCandidate {
  surfaces: Map<string, number>;
  normalizedName: string;
  score: number;
  signals: Set<string>;
  sources: EngineSourceReference[];
}

const TITLE_CONNECTOR = /\b(?:and|after|as|but|for|from|is|not|to|versus|vs|with)\b|[:;,/—-]/giu;
const ACRONYM = /\b[A-Z][A-Z0-9]{1,9}\b/gu;
const TECHNICAL_NAME = /\b[A-Z][a-z]*[A-Z][A-Za-z0-9]*\b/gu;
const DEFINITION_SUBJECT =
  /(?:^|[.!?]\s+)([A-Z][\p{L}\p{N}-]+(?:\s+[a-z][\p{L}\p{N}-]+){0,3})\s+(?:are|assigns|contains|controls|evaluates|is|protects|provides|stores|supports|uses)\b/gmu;
const QUESTION_OBJECT =
  /\b(?:compare|explain|how does|how should|teach me|what is|where does)\s+([^?!.]{2,80})/giu;
const QUALIFIED_NOUN =
  /\b([\p{L}\p{N}-]+(?:\s+[\p{L}\p{N}-]+){1,4})\s+(?:approach|function|method|strategy)\b/giu;

function containsNormalizedPhrase(text: string, phrase: string): boolean {
  const textTerms = tokenize(text);
  const phraseTerms = tokenize(phrase);

  if (phraseTerms.length === 0) {
    return false;
  }

  const normalizedText = ` ${textTerms.join(" ")} `;
  return normalizedText.includes(` ${phraseTerms.join(" ")} `);
}

function titleSeeds(title: string, conversationText: string): string[] {
  const seeds = new Set<string>();

  for (const chunk of title.split(TITLE_CONNECTOR)) {
    const words = chunk
      .trim()
      .split(/\s+/u)
      .filter((word) => {
        const normalized = normalizeToken(word);
        return normalized.length >= 2 && !TITLE_NOISE_WORDS.has(normalized);
      });

    if (words.length > 0) {
      seeds.add(words.slice(0, 4).join(" "));
    }

    for (const word of words) {
      const looksNamed = /^[A-Z][A-Za-z0-9-]*$/u.test(word);
      if (looksNamed || containsNormalizedPhrase(conversationText, word)) {
        seeds.add(word);
      }
    }

    const firstWord = words[0];
    const secondWord = words[1];
    if (
      words.length === 2 &&
      firstWord !== undefined &&
      secondWord !== undefined &&
      /^[A-Z][A-Za-z0-9-]*$/u.test(firstWord)
    ) {
      seeds.add(secondWord);
    }
  }

  return [...seeds];
}

function chooseName(surfaces: ReadonlyMap<string, number>): string {
  return (
    [...surfaces.entries()].sort(([leftName, leftCount], [rightName, rightCount]) => {
      const countDifference = rightCount - leftCount;
      if (countDifference !== 0) {
        return countDifference;
      }

      const leftIsAcronym = /^[A-Z][A-Z0-9]*$/u.test(leftName);
      const rightIsAcronym = /^[A-Z][A-Z0-9]*$/u.test(rightName);
      if (leftIsAcronym !== rightIsAcronym) {
        return leftIsAcronym ? -1 : 1;
      }

      return leftName.localeCompare(rightName);
    })[0]?.[0] ?? "Unknown"
  );
}

function addCandidate(
  candidates: Map<string, MutableCandidate>,
  surface: string,
  score: number,
  signal: string,
  source: EngineSourceReference,
): void {
  const normalizedName = normalizeConceptName(surface);
  if (normalizedName.length < 2) {
    return;
  }

  const existing = candidates.get(normalizedName) ?? {
    surfaces: new Map<string, number>(),
    normalizedName,
    score: 0,
    signals: new Set<string>(),
    sources: [],
  };

  const displaySurface = /^[A-Z][A-Z0-9]*$/u.test(surface.trim())
    ? surface.trim()
    : titleCase(surface.trim());
  existing.surfaces.set(displaySurface, (existing.surfaces.get(displaySurface) ?? 0) + 1);
  existing.score = Math.max(existing.score, score);
  existing.signals.add(signal);
  existing.sources.push(source);
  candidates.set(normalizedName, existing);
}

function knowledgeSpaceName(conversations: readonly NormalizedConversation[]): string | undefined {
  const names = conversations
    .map((conversation) => conversation.metadata.knowledgeSpace)
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0);
  const uniqueNames = new Set(names);
  return uniqueNames.size === 1 ? names[0] : undefined;
}

export function extractConceptCandidates(
  conversations: readonly NormalizedConversation[],
  segments: readonly KnowledgeSegment[],
): ConceptCandidate[] {
  const candidates = new Map<string, MutableCandidate>();
  const conversationById = new Map(
    conversations.map((conversation) => [conversation.externalId, conversation]),
  );
  const segmentsByConversation = new Map<string, KnowledgeSegment[]>();
  for (const segment of segments) {
    const existing = segmentsByConversation.get(segment.conversationExternalId) ?? [];
    existing.push(segment);
    segmentsByConversation.set(segment.conversationExternalId, existing);
  }

  for (const conversation of conversations) {
    const conversationSegments = segmentsByConversation.get(conversation.externalId) ?? [];
    const conversationText = conversation.messages.map((message) => message.content).join("\n");
    if (conversation.title !== undefined) {
      for (const seed of titleSeeds(conversation.title, conversationText)) {
        let matchedMessages = false;
        for (const segment of conversationSegments) {
          if (containsNormalizedPhrase(segment.text, seed)) {
            addCandidate(candidates, seed, 0.82, "conversation-title", segment.source);
            matchedMessages = true;
          }
        }

        if (!matchedMessages) {
          addCandidate(
            candidates,
            seed,
            0.7,
            "conversation-title-metadata",
            metadataSource(conversation),
          );
        }
      }
    }
  }

  for (const segment of segments) {
    const conversation = conversationById.get(segment.conversationExternalId);
    if (conversation === undefined) {
      continue;
    }

    const titleTerms = new Set(tokenize(conversation.title ?? ""));
    const termCounts = new Map<string, number>();
    for (const term of tokenize(segment.text)) {
      termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
    }

    for (const match of segment.text.matchAll(ACRONYM)) {
      const surface = match[0];
      if (surface !== undefined) {
        addCandidate(candidates, surface, 0.9, "acronym", segment.source);
      }
    }

    for (const match of segment.text.matchAll(TECHNICAL_NAME)) {
      const surface = match[0];
      if (surface !== undefined) {
        addCandidate(candidates, surface, 0.76, "mixed-case-name", segment.source);
      }
    }

    for (const match of segment.text.matchAll(DEFINITION_SUBJECT)) {
      const surface = match[1];
      const firstRawWord = normalizeToken(surface?.split(/\s+/u)[0] ?? "");
      if (
        surface !== undefined &&
        tokenize(surface).length > 0 &&
        tokenize(surface)[0] === firstRawWord
      ) {
        addCandidate(candidates, surface, 0.74, "definition-subject", segment.source);
      }
    }

    for (const match of segment.text.matchAll(QUESTION_OBJECT)) {
      const questionObject = match[1] ?? "";
      const terms = tokenize(questionObject).slice(0, 3);
      if (questionObject.includes("-") && terms.length >= 2) {
        addCandidate(
          candidates,
          terms.slice(0, 2).join(" "),
          0.7,
          "question-object",
          segment.source,
        );
      }
      if (questionObject.includes("-") && terms.length >= 3) {
        addCandidate(candidates, terms.join(" "), 0.66, "question-object", segment.source);
      }
    }

    for (const match of segment.text.matchAll(QUALIFIED_NOUN)) {
      const terms = tokenize(match[1] ?? "").slice(-2);
      if (terms.length === 2) {
        addCandidate(candidates, terms.join(" "), 0.72, "qualified-noun", segment.source);
      }
    }

    for (const [term, count] of termCounts) {
      if (term.length >= 4 && (count >= 3 || (count >= 2 && titleTerms.has(term)))) {
        addCandidate(candidates, term, 0.62, "repeated-term", segment.source);
      }
    }
  }

  const rootName = knowledgeSpaceName(conversations);
  if (rootName !== undefined) {
    for (const conversation of conversations) {
      addCandidate(
        candidates,
        rootName,
        1,
        "knowledge-space-metadata",
        metadataSource(conversation),
      );
    }
  }

  const extracted = [...candidates.values()]
    .map((candidate): ConceptCandidate => {
      const name = chooseName(candidate.surfaces);
      return {
        id: stableId("candidate", candidate.normalizedName),
        name,
        normalizedName: candidate.normalizedName,
        aliases: [...candidate.surfaces.keys()].filter((surface) => surface !== name).sort(),
        score: candidate.score,
        signals: [...candidate.signals].sort(),
        sources: uniqueSources(candidate.sources),
      };
    })
    .sort((left, right) => left.normalizedName.localeCompare(right.normalizedName));

  return extracted.map((candidate) => ({
    ...candidate,
    sources: uniqueSources([
      ...candidate.sources,
      ...segments
        .filter((segment) =>
          [candidate.name, ...candidate.aliases].some((name) =>
            containsNormalizedPhrase(segment.text, name),
          ),
        )
        .map((segment) => segment.source),
    ]),
  }));
}
