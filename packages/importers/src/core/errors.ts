export type ImporterErrorCode =
  | "CONVERSATION_EMPTY"
  | "FILE_CONTENT_INVALID"
  | "FILE_NAME_INVALID"
  | "FILE_SIZE_EXCEEDED"
  | "FILE_TYPE_MISMATCH"
  | "FILE_TYPE_UNSUPPORTED"
  | "FIXTURE_INVALID"
  | "JSON_STRUCTURE_INVALID"
  | "MESSAGE_CONTENT_EMPTY"
  | "MESSAGE_LIMIT_EXCEEDED"
  | "MESSAGE_INDEX_DUPLICATE"
  | "MESSAGE_INDEX_GAP"
  | "TEXT_ENCODING_INVALID";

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
