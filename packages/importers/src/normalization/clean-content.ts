import { ImporterError } from "../core/errors.js";

function removeUnsafeControlCharacters(value: string): string {
  return Array.from(value, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    const isAllowedWhitespace = character === "\n" || character === "\t";
    const isUnsafeControl =
      (codePoint >= 0 && codePoint <= 8) ||
      (codePoint >= 11 && codePoint <= 31) ||
      codePoint === 127;

    return isUnsafeControl && !isAllowedWhitespace ? "" : character;
  }).join("");
}

function cleanText(value: string): string {
  const withoutByteOrderMark = value.replaceAll("\uFEFF", "");
  const normalizedLines = withoutByteOrderMark.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
  const withoutUnsafeControls = removeUnsafeControlCharacters(normalizedLines);

  return withoutUnsafeControls
    .normalize("NFKC")
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .trim();
}

export function cleanMessageContent(value: string): string {
  const cleaned = cleanText(value);

  if (cleaned.length === 0) {
    throw new ImporterError(
      "MESSAGE_CONTENT_EMPTY",
      "Message content is empty after normalization.",
    );
  }

  return cleaned;
}

export function cleanOptionalText(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  const cleaned = cleanText(value);
  return cleaned.length > 0 ? cleaned : undefined;
}
