export type ImporterErrorCode =
  | "CONVERSATION_EMPTY"
  | "FIXTURE_INVALID"
  | "MESSAGE_CONTENT_EMPTY"
  | "MESSAGE_INDEX_DUPLICATE"
  | "MESSAGE_INDEX_GAP";

export class ImporterError extends Error {
  public constructor(
    public readonly code: ImporterErrorCode,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "ImporterError";
  }
}
