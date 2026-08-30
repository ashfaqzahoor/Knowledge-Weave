import { ImporterError } from "../core/errors.js";

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_FILE_MESSAGES = 5_000;

export type SupportedFileFormat = "json" | "markdown" | "text";

const MEDIA_TYPES: Record<SupportedFileFormat, ReadonlySet<string>> = {
  json: new Set(["application/json", "text/json", "application/octet-stream"]),
  markdown: new Set(["text/markdown", "text/plain", "application/octet-stream"]),
  text: new Set(["text/plain", "application/octet-stream"]),
};

export interface ValidatedFile {
  fileName: string;
  format: SupportedFileFormat;
  text: string;
}

function fileFormat(fileName: string): SupportedFileFormat {
  const extension = fileName.slice(fileName.lastIndexOf(".") + 1).toLocaleLowerCase("en-US");
  if (extension === "json") return "json";
  if (extension === "md" || extension === "markdown") return "markdown";
  if (extension === "txt") return "text";
  throw new ImporterError(
    "FILE_TYPE_UNSUPPORTED",
    "Only JSON, Markdown, and TXT files are supported.",
  );
}

function safeFileName(value: string): string {
  const name = value.trim();
  const containsControlCharacter = Array.from(name).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
  });
  if (
    name.length === 0 ||
    name.length > 180 ||
    name === "." ||
    name === ".." ||
    name.includes("/") ||
    name.includes("\\") ||
    containsControlCharacter
  ) {
    throw new ImporterError("FILE_NAME_INVALID", "The uploaded filename is not safe.");
  }
  return name;
}

export function validateConversationFile(input: {
  fileName: string;
  mediaType?: string;
  bytes: Uint8Array;
}): ValidatedFile {
  const fileName = safeFileName(input.fileName);
  const format = fileFormat(fileName);
  if (input.bytes.byteLength === 0) {
    throw new ImporterError("FILE_CONTENT_INVALID", "The uploaded file is empty.");
  }
  if (input.bytes.byteLength > MAX_FILE_BYTES) {
    throw new ImporterError(
      "FILE_SIZE_EXCEEDED",
      `Files must be ${MAX_FILE_BYTES / 1024 / 1024} MB or smaller.`,
    );
  }

  const mediaType = input.mediaType?.split(";", 1)[0]?.trim().toLocaleLowerCase("en-US");
  if (mediaType && !MEDIA_TYPES[format].has(mediaType)) {
    throw new ImporterError(
      "FILE_TYPE_MISMATCH",
      "The filename and reported file type do not match.",
    );
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(input.bytes);
  } catch (error) {
    throw new ImporterError("TEXT_ENCODING_INVALID", "Files must contain valid UTF-8 text.", {
      cause: error,
    });
  }
  if (text.includes("\0")) {
    throw new ImporterError("FILE_CONTENT_INVALID", "Binary file content is not supported.");
  }
  return { fileName, format, text };
}
