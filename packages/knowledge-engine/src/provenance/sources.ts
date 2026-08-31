import type { NormalizedConversation } from "@conversation-knowledge/importers";

import type { EngineSourceReference, KnowledgeSegment } from "../types.js";

const EXTRACTOR_VERSION = "deterministic-v0";

export function sourceForRange(
  conversation: NormalizedConversation,
  messageStart: number,
  messageEnd: number,
): EngineSourceReference {
  const messages = conversation.messages.filter(
    (message) => message.index >= messageStart && message.index <= messageEnd,
  );

  return {
    origin: "messages",
    provider: conversation.provider,
    conversationExternalId: conversation.externalId,
    ...(conversation.title === undefined ? {} : { conversationTitle: conversation.title }),
    ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
    messageStart,
    messageEnd,
    messageHashes: messages.map((message) => message.contentHash),
    extractorVersion: EXTRACTOR_VERSION,
  };
}

export function metadataSource(conversation: NormalizedConversation): EngineSourceReference {
  return {
    origin: "conversation-metadata",
    provider: conversation.provider,
    conversationExternalId: conversation.externalId,
    ...(conversation.title === undefined ? {} : { conversationTitle: conversation.title }),
    ...(conversation.sourceUrl === undefined ? {} : { sourceUrl: conversation.sourceUrl }),
    messageHashes: [],
    extractorVersion: EXTRACTOR_VERSION,
  };
}

export function sourceKey(source: EngineSourceReference): string {
  return [
    source.origin,
    source.provider,
    source.conversationExternalId,
    source.messageStart ?? "metadata",
    source.messageEnd ?? "metadata",
  ].join(":");
}

export function uniqueSources(sources: readonly EngineSourceReference[]): EngineSourceReference[] {
  return [...new Map(sources.map((source) => [sourceKey(source), source])).values()].sort(
    (left, right) => sourceKey(left).localeCompare(sourceKey(right)),
  );
}

export function segmentSourceKey(segment: KnowledgeSegment): string {
  return sourceKey(segment.source);
}
