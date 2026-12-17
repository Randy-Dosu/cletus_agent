import { CletusError, ErrorCodes } from "./errors";
import { newId, nowIso } from "./ids";
import type { Store } from "./store";
import type { Classification, BaseRecord } from "./types";

/**
 * Phase 4 — File handling domain logic (pure helpers + types).
 * Binary parsing lives in apps/web/lib/files/parsers.ts (server-only).
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB per file (MVP_SCOPE.md)
export const MAX_USER_BYTES = 500 * 1024 * 1024; // 500 MB per user
export const MAX_ARCHIVE_ENTRIES = 200;
export const MAX_ARCHIVE_UNCOMPRESSED_BYTES = 50 * 1024 * 1024;
export const MAX_EXTRACTED_CHARS = 200_000;

export interface FileTypeSpec {
  mime: string;
  extensions: string[];
  kind: "pdf" | "docx" | "pptx" | "text" | "csv" | "markdown" | "json" | "archive";
}

export const SUPPORTED_FILE_TYPES: FileTypeSpec[] = [
  { mime: "application/pdf", extensions: [".pdf"], kind: "pdf" },
  { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", extensions: [".docx"], kind: "docx" },
  { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", extensions: [".pptx"], kind: "pptx" },
  { mime: "text/plain", extensions: [".txt"], kind: "text" },
  { mime: "text/markdown", extensions: [".md", ".markdown"], kind: "markdown" },
  { mime: "text/csv", extensions: [".csv"], kind: "csv" },
  { mime: "application/json", extensions: [".json"], kind: "json" },
  { mime: "application/zip", extensions: [".zip"], kind: "archive" },
];

export function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf(".");
  return idx >= 0 ? filename.slice(idx).toLowerCase() : "";
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/[\\/]/g, "_").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || "file").slice(0, 180);
}

/** Magic-number checks per supported family. */
export function detectSignature(buf: Uint8Array): { kind: FileTypeSpec["kind"] | "unknown"; mime: string } {
  const startsWith = (bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);
  if (startsWith([0x25, 0x50, 0x44, 0x46])) return { kind: "pdf", mime: "application/pdf" }; // %PDF
  if (startsWith([0x50, 0x4b, 0x03, 0x04])) {
    return { kind: "archive", mime: "application/zip" }; // zip container (also docx)
  }
  const sample = new TextDecoder("utf-8", { fatal: false }).decode(buf.slice(0, 512));
  if (/[\u0000-\u0008\u000e-\u001f]/.test(sample)) return { kind: "unknown", mime: "application/octet-stream" };
  const lowerName = sample.trimStart().toLowerCase();
  if (lowerName.startsWith("{") || lowerName.startsWith("[")) return { kind: "json", mime: "application/json" };
  return { kind: "text", mime: "text/plain" };
}

export interface ValidationOutcome {
  ok: boolean;
  reason?: string;
  kind?: FileTypeSpec["kind"];
  mime?: string;
  /** For DOCX: zip magic + .docx extension; the parser validates the OOXML structure. */
  declaredKind?: FileTypeSpec["kind"];
}

export function validateUpload(filename: string, size: number, buf: Uint8Array): ValidationOutcome {
  if (size <= 0) return { ok: false, reason: "File is empty" };
  if (size > MAX_FILE_BYTES) return { ok: false, reason: "File exceeds the 10 MB per-file limit" };
  const ext = extensionOf(filename);
  const spec = SUPPORTED_FILE_TYPES.find((t) => t.extensions.includes(ext));
  if (!spec) return { ok: false, reason: `Unsupported file type "${ext || "(none)"}"` };

  const sig = detectSignature(buf);
  if (spec.kind === "pdf" && sig.kind !== "pdf") return { ok: false, reason: "File signature does not match PDF" };
  if (spec.kind === "docx" || spec.kind === "pptx") {
    if (sig.kind !== "archive") return { ok: false, reason: "File signature does not match Office document (zip container expected)" };
    // A .docx must contain word/document.xml — validated again by the parser.
  }
  if (spec.kind === "archive" && sig.kind !== "archive") return { ok: false, reason: "File signature does not match ZIP" };
  if ((spec.kind === "text" || spec.kind === "markdown" || spec.kind === "csv" || spec.kind === "json") && sig.kind === "unknown") {
    return { ok: false, reason: "Binary content in a text file is not allowed" };
  }
  if (spec.kind === "json" && sig.kind !== "json" && sig.kind !== "text") return { ok: false, reason: "File does not look like JSON" };
  if (spec.mime !== "application/zip" && sig.kind === "archive" && spec.kind !== "docx" && spec.kind !== "pptx") return { ok: false, reason: "Unexpected archive content" };
  return { ok: true, kind: sig.kind === "unknown" ? spec.kind : sig.kind, mime: spec.mime, declaredKind: spec.kind };
}

export interface ExtractedPage {
  page: number | null;
  section: string | null;
  text: string;
}

export interface ExtractedDocument {
  pages: ExtractedPage[];
  /** Chunks ready for indexing and citation. */
  chunks: Array<{ index: number; page: number | null; section: string | null; text: string }>;
  truncated: boolean;
}

export function chunkPages(pages: ExtractedPage[], chunkChars = 1200, overlap = 100): ExtractedDocument["chunks"] {
  const chunks: ExtractedDocument["chunks"] = [];
  let index = 0;
  let totalChars = 0;
  for (const page of pages) {
    const text = page.text.replace(/\r\n/g, "\n").trim();
    if (!text) continue;
    if (totalChars >= MAX_EXTRACTED_CHARS) break;
    let start = 0;
    while (start < text.length) {
      const slice = text.slice(start, start + chunkChars);
      totalChars += slice.length;
      chunks.push({ index: index++, page: page.page, section: page.section, text: slice });
      if (start + chunkChars >= text.length) break;
      start += chunkChars - overlap;
    }
  }
  return chunks;
}

export interface FileRecord extends BaseRecord {
  filename: string;
  mime: string;
  size: number;
  kind: string;
  classification: Classification;
  scanStatus: "quarantined" | "validated" | "rejected";
  status: "uploaded" | "processing" | "parsed" | "failed" | "deleted";
  storagePath: string;
  projectId?: string | null;
  conversationId?: string | null;
  retained: boolean;
  pageCount: number | null;
  error?: string | null;
  processedAt?: string | null;
}

export interface FileChunkRecord extends BaseRecord {
  fileId: string;
  index: number;
  page: number | null;
  section: string | null;
  text: string;
}

export async function userStorageUsed(store: Store, userId: string): Promise<number> {
  const files = await store.list<FileRecord>("files", { ownerId: userId });
  return files.filter((f) => !f.deletedAt && f.status !== "deleted").reduce((sum, f) => sum + (f.size || 0), 0);
}

export function checkQuota(usedBytes: number, incomingSize: number): void {
  if (usedBytes + incomingSize > MAX_USER_BYTES) {
    throw new CletusError(ErrorCodes.QUOTA_EXCEEDED, "Upload quota exceeded (500 MB per user)", 413);
  }
}

// ---------------------------------------------------------------------------
// Simple keyword retrieval with page/section citations
// ---------------------------------------------------------------------------
export interface Citation {
  fileId: string;
  filename: string;
  chunkIndex: number;
  page: number | null;
  section: string | null;
  snippet: string;
  score: number;
}

const STOPWORDS = new Set(["the", "and", "for", "with", "that", "this", "from", "have", "what", "about", "into", "your", "are", "was", "were", "will", "please", "can", "de", "la", "que", "los", "las", "una", "por", "con", "para", "del", "como", "más"]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export function searchChunks(
  query: string,
  chunks: Array<FileChunkRecord & { filename: string }>,
  limit = 5,
): Citation[] {
  const terms = Array.from(new Set(tokenize(query)));
  if (terms.length === 0) return [];
  const scored = chunks.map((c) => {
    const hay = c.text.toLowerCase();
    let score = 0;
    for (const term of terms) {
      const matches = hay.split(term).length - 1;
      if (matches > 0) score += Math.min(matches, 5) * (term.length > 5 ? 2 : 1);
    }
    if (score > 0 && c.page != null) score += 0.25; // slight preference for page-addressable chunks
    return { c, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ c, score }) => ({
      fileId: c.fileId,
      filename: c.filename,
      chunkIndex: c.index,
      page: c.page,
      section: c.section,
      snippet: c.text.slice(0, 420),
      score: Math.round(score * 100) / 100,
    }));
}

export function formatCitations(citations: Citation[]): string {
  return citations
    .map((c) => `[${c.filename}${c.page != null ? `, p.${c.page}` : c.section ? `, §${c.section}` : ""}]`)
    .join(" ");
}

export function buildLibraryRecord(input: {
  id?: string;
  workspaceId: string;
  ownerId: string;
  filename: string;
  mime: string;
  size: number;
  kind: string;
  classification: Classification;
  storagePath: string;
  projectId?: string | null;
  retained?: boolean;
}): FileRecord {
  const ts = nowIso();
  return {
    id: input.id || newId("fil"),
    workspaceId: input.workspaceId,
    ownerId: input.ownerId,
    createdAt: ts,
    updatedAt: ts,
    deletedAt: null,
    filename: sanitizeFilename(input.filename),
    mime: input.mime,
    size: input.size,
    kind: input.kind,
    classification: input.classification,
    scanStatus: "quarantined",
    status: "uploaded",
    storagePath: input.storagePath,
    projectId: input.projectId ?? null,
    conversationId: null,
    retained: input.retained ?? true,
    pageCount: null,
    error: null,
    processedAt: null,
  };
}
