/** Only full, bounded text replacements can be placed in the editor. Never interpret a patch as a file. */
export function validateSuggestedReplacement(text: string): string | null {
  if (!text.trim()) return "The suggested replacement is empty.";
  if (new TextEncoder().encode(text).length > 12_000) return "The suggested replacement exceeds 12 KB.";
  if (text.includes("\0")) return "The suggested replacement contains binary data.";
  if (/^(?:diff --git |--- [^\n]*\n\+\+\+ |@@ -\d)/m.test(text)) return "Diffs cannot be applied as complete files. Ask for the full replacement.";
  return null;
}
