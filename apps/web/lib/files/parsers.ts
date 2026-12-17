import { MAX_ARCHIVE_ENTRIES, MAX_ARCHIVE_UNCOMPRESSED_BYTES, chunkPages, type ExtractedDocument, type ExtractedPage } from "@cletus/core";

/**
 * Server-only document parsing for the MVP types: PDF, DOCX, TXT, Markdown, CSV, JSON, ZIP.
 * Parsing is isolated in quarantine and never executes macros/scripts from uploads.
 */

function textPages(text: string, sectionSplit?: RegExp): ExtractedPage[] {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!sectionSplit) return [{ page: null, section: null, text: normalized }];
  const parts = normalized.split(sectionSplit).filter((p) => p.trim());
  return parts.map((p, i) => ({ page: null, section: `section-${i + 1}`, text: p }));
}

export async function parsePdf(buf: Buffer): Promise<ExtractedPage[]> {
  const { PDFParse } = await import("pdf-parse");
  const parser = new PDFParse({ data: buf });
  try {
    const result = await parser.getText();
    const pages: ExtractedPage[] = [];
    for (const p of result.pages || []) {
      pages.push({ page: p.num, section: null, text: (p.text || "").trim() });
    }
    if (pages.length === 0 && result.text) pages.push({ page: 1, section: null, text: result.text.trim() });
    return pages;
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

export async function parseDocx(buf: Buffer): Promise<ExtractedPage[]> {
  const mammoth = await import("mammoth");
  const result = await mammoth.extractRawText({ buffer: buf });
  const text = (result.value || "").replace(/\r\n/g, "\n").trim();
  if (!text) return [{ page: null, section: null, text: "" }];
  // Split into ~2500-char sections with numbering for citation
  const sections: ExtractedPage[] = [];
  const paras = text.split(/\n{2,}/).filter((p) => p.trim());
  let current = "";
  let idx = 1;
  for (const para of paras) {
    if (current.length + para.length > 2500 && current) {
      sections.push({ page: null, section: `section-${idx++}`, text: current.trim() });
      current = "";
    }
    current += `${para}\n\n`;
  }
  if (current.trim()) sections.push({ page: null, section: `section-${idx}`, text: current.trim() });
  return sections;
}

export async function parseCsv(buf: Buffer): Promise<ExtractedPage[]> {
  // Encode rows as readable lines without evaluating formulas
  const text = buf.toString("utf8").replace(/\r\n/g, "\n");
  return [{ page: null, section: "csv", text }];
}

export async function parseZipEntries(buf: Buffer): Promise<ExtractedPage[]> {
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(buf, { checkCRC32: false });
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ARCHIVE_ENTRIES) {
    throw new Error(`Archive has too many entries (${entries.length} > ${MAX_ARCHIVE_ENTRIES})`);
  }
  const pages: ExtractedPage[] = [];
  let total = 0;
  for (const entry of entries) {
    if (entry.dir) continue;
    const name = entry.name;
    // Defend against path traversal entries: never extract to disk, only read text safely in memory
    if (name.includes("..") || name.startsWith("/") || name.includes("\\")) {
      pages.push({ page: null, section: name, text: `[skipped suspicious archive entry: ${name}]` });
      continue;
    }
    const lower = name.toLowerCase();
    const isTextLike = /\.(txt|md|markdown|csv|json|log)$/.test(lower);
    if (!isTextLike) continue;
    const entryData = await entry.async("uint8array");
    total += entryData.byteLength;
    if (total > MAX_ARCHIVE_UNCOMPRESSED_BYTES) throw new Error("Archive uncompressed size exceeds limit");
    pages.push({ page: null, section: name, text: new TextDecoder().decode(entryData) });
  }
  if (pages.length === 0) pages.push({ page: null, section: null, text: "[archive contained no readable text entries]" });
  return pages;
}

/** Parse only slide text; streamed decompression is capped and scripts/relationships are ignored. */
export async function parsePptx(buf: Buffer): Promise<ExtractedPage[]> {
  const JSZip = (await import("jszip")).default;
  const { SaxesParser } = await import("saxes");
  const zip = await JSZip.loadAsync(buf);
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ARCHIVE_ENTRIES) throw new Error("Presentation has too many entries");
  const slides = entries.filter((e) => !e.dir && /^ppt\/slides\/slide[1-9]\d*\.xml$/.test(e.name))
    .sort((a, b) => Number(a.name.match(/slide(\d+)/)?.[1]) - Number(b.name.match(/slide(\d+)/)?.[1]));
  if (!slides.length) throw new Error("No slides found in presentation");
  let total = 0;
  const pages: ExtractedPage[] = [];
  for (const slide of slides) {
    const xml = await new Promise<string>((resolve, reject) => {
      let bytes = 0; const chunks: Uint8Array[] = [];
      const stream = (slide as unknown as { internalStream(type: string): { on(event: string, callback: (...args: any[]) => void): any; pause(): void; resume(): void } }).internalStream("uint8array");
      stream.on("data", (chunk: Uint8Array) => {
        bytes += chunk.length; total += chunk.length;
        if (bytes > 2_000_000 || total > MAX_ARCHIVE_UNCOMPRESSED_BYTES) { stream.pause(); reject(new Error("Presentation exceeds extraction limit")); return; }
        chunks.push(chunk);
      }).on("error", reject).on("end", () => resolve(Buffer.concat(chunks).toString("utf8"))).resume();
    });
    const parser = new SaxesParser({ xmlns: true });
    let inText = false; const text: string[] = [];
    parser.on("opentag", (tag) => { if (tag.local === "t" && tag.uri === "http://schemas.openxmlformats.org/drawingml/2006/main") inText = true; });
    parser.on("text", (value) => { if (inText) text.push(value); });
    parser.on("closetag", (tag) => { if (tag.local === "t") inText = false; });
    parser.write(xml).close();
    pages.push({ page: Number(slide.name.match(/slide(\d+)/)?.[1]), section: "slide", text: text.join(" ").trim() });
  }
  if (!pages.some((p) => p.text)) throw new Error("No selectable slide text found");
  return pages;
}

export async function parseFile(kind: string, buf: Buffer, filename: string): Promise<ExtractedDocument> {
  let pages: ExtractedPage[];
  switch (kind) {
    case "pdf":
      pages = await parsePdf(buf);
      break;
    case "docx":
      pages = await parseDocx(buf);
      break;
    case "pptx":
      pages = await parsePptx(buf);
      break;
    case "csv":
      pages = await parseCsv(buf);
      break;
    case "json":
      pages = textPages(buf.toString("utf8"), undefined);
      break;
    case "markdown":
      pages = textPages(buf.toString("utf8"), /(?=^#{1,3}\s)/m);
      break;
    case "archive":
      pages = await parseZipEntries(buf);
      break;
    default:
      pages = textPages(buf.toString("utf8"), undefined);
  }
  const valid = pages.filter((p) => p.text !== undefined);
  const chunks = chunkPages(valid);
  const totalChars = valid.reduce((sum, p) => sum + p.text.length, 0);
  return { pages: valid, chunks, truncated: totalChars > 200_000 };
}

export function describeParseError(err: unknown, filename: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  return `Could not parse ${filename}: ${msg.slice(0, 160)}`;
}
