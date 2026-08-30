import type { NormalizedConversation, NormalizedMessage } from "@conversation-knowledge/importers";

import { sourceForRange } from "../provenance/sources.js";
import { jaccard, stableId, termSet, tokenize } from "../text/terms.js";
import type { KnowledgeSegment } from "../types.js";

interface Exchange {
  messages: readonly NormalizedMessage[];
  userTermCount: number;
  terms: Set<string>;
}

function toExchange(messages: readonly NormalizedMessage[]): Exchange {
  const text = messages.map((message) => message.content).join("\n");
  const userText = messages
    .filter((message) => message.role === "user")
    .map((message) => message.content)
    .join(" ");

  return {
    messages,
    userTermCount: tokenize(userText).length,
    terms: termSet(text),
  };
}

function groupExchanges(messages: readonly NormalizedMessage[]): Exchange[] {
  const exchanges: NormalizedMessage[][] = [];
  let current: NormalizedMessage[] = [];

  for (const message of messages) {
    if (message.role === "user" && current.some((item) => item.role === "user")) {
      exchanges.push(current);
      current = [];
    }

    current.push(message);
  }

  if (current.length > 0) {
    exchanges.push(current);
  }

  return exchanges.map(toExchange);
}

function shouldStartNewSegment(currentTerms: ReadonlySet<string>, nextExchange: Exchange): boolean {
  if (nextExchange.userTermCount <= 1 || currentTerms.size < 3 || nextExchange.terms.size < 3) {
    return false;
  }

  return jaccard(currentTerms, nextExchange.terms) < 0.02;
}

function buildSegment(
  conversation: NormalizedConversation,
  ordinal: number,
  messages: readonly NormalizedMessage[],
): KnowledgeSegment {
  const first = messages[0];
  const last = messages.at(-1);

  if (first === undefined || last === undefined) {
    throw new Error("A knowledge segment cannot be empty.");
  }

  const text = messages.map((message) => message.content).join("\n");

  return {
    id: stableId("segment", `${conversation.provider}:${conversation.externalId}:${ordinal}`),
    conversationExternalId: conversation.externalId,
    ordinal,
    messageStart: first.index,
    messageEnd: last.index,
    text,
    terms: [...termSet(text)].sort(),
    source: sourceForRange(conversation, first.index, last.index),
  };
}

export function segmentConversations(
  conversations: readonly NormalizedConversation[],
): KnowledgeSegment[] {
  return conversations.flatMap((conversation) => {
    const exchanges = groupExchanges(conversation.messages);
    const segments: KnowledgeSegment[] = [];
    let currentMessages: NormalizedMessage[] = [];
    let currentTerms = new Set<string>();

    for (const exchange of exchanges) {
      if (currentMessages.length > 0 && shouldStartNewSegment(currentTerms, exchange)) {
        segments.push(buildSegment(conversation, segments.length, currentMessages));
        currentMessages = [];
        currentTerms = new Set<string>();
      }

      currentMessages.push(...exchange.messages);
      for (const term of exchange.terms) {
        currentTerms.add(term);
      }
    }

    if (currentMessages.length > 0) {
      segments.push(buildSegment(conversation, segments.length, currentMessages));
    }

    return segments;
  });
}
