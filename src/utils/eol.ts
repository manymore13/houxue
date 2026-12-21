export type EolMode = "LF" | "CRLF";

/**
 * Normalizes CRLF and lone CR line endings to LF so text from disk can be
 * compared reliably against CodeMirror's internal LF-only document model.
 */
export function normalizeToLf(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/**
 * Restores the target line ending style when reading text out of CodeMirror
 * back into editor state so editing a CRLF file does not silently rewrite the
 * entire file to LF.
 */
export function restoreLineEndings(text: string, eol: EolMode): string {
  const lf = normalizeToLf(text);
  return eol === "CRLF" ? lf.replace(/\n/g, "\r\n") : lf;
}

/**
 * Compares a CodeMirror document string with raw tab content without treating
 * pure line-ending differences (CRLF vs LF) as unsaved edits.
 */
export function isDocContentEqual(docText: string, rawContent: string): boolean {
  return normalizeToLf(docText) === normalizeToLf(rawContent);
}
