export type IncrementalProvider = "CHATGPT" | "CLAUDE" | "GEMINI" | "OTHER";

export interface ImportMessageCheckpoint {
  position: number;
  contentHash: string;
}

export interface IncomingConversationCheckpoint {
  provider: IncrementalProvider;
  externalId: string;
  contentHash: string;
  messages: readonly ImportMessageCheckpoint[];
}

export interface StoredConversationCheckpoint extends IncomingConversationCheckpoint {
  id: string;
}

export interface ConversationImportDelta {
  provider: IncrementalProvider;
  externalId: string;
  previousContentHash?: string;
  newPositions: readonly number[];
  changedPositions: readonly number[];
  unchangedPositions: readonly number[];
  removedPositions: readonly number[];
}

export interface IncrementalImportPlan {
  conversations: readonly ConversationImportDelta[];
  newMessageCount: number;
  changedMessageCount: number;
  unchangedMessageCount: number;
  removedMessageCount: number;
  processedMessageCount: number;
}

function conversationKey(provider: IncrementalProvider, externalId: string): string {
  return `${provider}\0${externalId}`;
}

function sorted(values: Iterable<number>): number[] {
  return [...values].sort((left, right) => left - right);
}

export function planIncrementalImport(
  incoming: readonly IncomingConversationCheckpoint[],
  stored: readonly StoredConversationCheckpoint[],
): IncrementalImportPlan {
  const storedByConversation = new Map(
    stored.map((conversation) => [
      conversationKey(conversation.provider, conversation.externalId),
      conversation,
    ]),
  );
  const conversations = incoming.map((conversation): ConversationImportDelta => {
    const previous = storedByConversation.get(
      conversationKey(conversation.provider, conversation.externalId),
    );
    const previousByPosition = new Map(
      previous?.messages.map((message) => [message.position, message.contentHash]) ?? [],
    );
    const incomingByPosition = new Map(
      conversation.messages.map((message) => [message.position, message.contentHash]),
    );
    const newPositions: number[] = [];
    const changedPositions: number[] = [];
    const unchangedPositions: number[] = [];
    for (const message of conversation.messages) {
      const previousHash = previousByPosition.get(message.position);
      if (previousHash === undefined) newPositions.push(message.position);
      else if (previousHash === message.contentHash) unchangedPositions.push(message.position);
      else changedPositions.push(message.position);
    }
    const removedPositions = sorted(
      [...previousByPosition.keys()].filter((position) => !incomingByPosition.has(position)),
    );
    return {
      provider: conversation.provider,
      externalId: conversation.externalId,
      ...(previous === undefined ? {} : { previousContentHash: previous.contentHash }),
      newPositions: sorted(newPositions),
      changedPositions: sorted(changedPositions),
      unchangedPositions: sorted(unchangedPositions),
      removedPositions,
    };
  });
  const newMessageCount = conversations.reduce(
    (count, item) => count + item.newPositions.length,
    0,
  );
  const changedMessageCount = conversations.reduce(
    (count, item) => count + item.changedPositions.length,
    0,
  );
  const unchangedMessageCount = conversations.reduce(
    (count, item) => count + item.unchangedPositions.length,
    0,
  );
  const removedMessageCount = conversations.reduce(
    (count, item) => count + item.removedPositions.length,
    0,
  );
  return {
    conversations,
    newMessageCount,
    changedMessageCount,
    unchangedMessageCount,
    removedMessageCount,
    processedMessageCount: newMessageCount + changedMessageCount,
  };
}
