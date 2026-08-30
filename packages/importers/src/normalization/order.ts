import { ImporterError } from "../core/errors.js";

export function orderMessages<TMessage extends { index: number }>(
  messages: readonly TMessage[],
): TMessage[] {
  const ordered = [...messages].sort((left, right) => left.index - right.index);

  for (const [expectedIndex, message] of ordered.entries()) {
    const previous = ordered[expectedIndex - 1];

    if (previous?.index === message.index) {
      throw new ImporterError(
        "MESSAGE_INDEX_DUPLICATE",
        `Message index ${message.index} appears more than once.`,
      );
    }

    if (message.index !== expectedIndex) {
      throw new ImporterError(
        "MESSAGE_INDEX_GAP",
        `Expected message index ${expectedIndex}, received ${message.index}.`,
      );
    }
  }

  return ordered;
}
