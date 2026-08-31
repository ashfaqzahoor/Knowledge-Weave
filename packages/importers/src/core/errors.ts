export type ImporterErrorCode =
  | "CLAUDE_RESPONSE_INVALID"
  | "CLAUDE_SHARE_UNAVAILABLE"
  | "CHATGPT_RESPONSE_INVALID"
  | "CHATGPT_SHARE_UNAVAILABLE"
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
  | "SHARED_URL_DNS_BLOCKED"
  | "SHARED_URL_FETCH_FAILED"
  | "SHARED_URL_INVALID"
  | "SHARED_URL_RESPONSE_TOO_LARGE"
  | "SHARED_URL_UNSUPPORTED"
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
