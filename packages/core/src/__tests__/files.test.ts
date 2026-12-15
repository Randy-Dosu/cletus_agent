import { describe, expect, it } from "vitest";
import {
  ErrorCodes,
  MAX_FILE_BYTES,
  MemoryStore,
  askAboutFiles,
  buildLibraryRecord,
  chunkPages,
  deleteFileCompletely,
  formatCitations,
  getFileForActor,
  registerIncomingFile,
  registerOwner,
  retrieveCitations,
  searchChunks,
  storeParsedFile,
  toActorForTest,
  validateUpload,
  type FileChunkRecord,
  type FileRecord,
} from "../test-helpers";

const ENV = { CLETUS_MODE: "demo", LLM_ALLOWED_PROVIDERS: "" };
const SECRET = "test-secret-for-approvals-0123456789";

async function setup() {
  const store = new MemoryStore();
  const owner = await registerOwner(store, { email: "o@g.co", password: "VeryLongPass123", displayName: "Owner" }, { defaultBudgetUsd: 10 });
  const actor = await toActorForTest(store, owner.user.id);
  return { store, actor, owner };
}

describe("Phase 4 file pipeline", () => {
  it("validates file types and signatures (rejects disguised files)", () => {
    const pdfMagic = new TextEncoder().encode("%PDF-1.7 hello world");
    expect(validateUpload("report.pdf", pdfMagic.length, pdfMagic).ok).toBe(true);
    // .pdf with plain text content → rejected
    const fakePdf = new TextEncoder().encode("this is not a pdf");
    expect(validateUpload("report.pdf", fakePdf.length, fakePdf).ok).toBe(false);
    // unsupported extension
    expect(validateUpload("evil.exe", 10, new Uint8Array([0x4d, 0x5a])).ok).toBe(false);
    // binary content in a text file
    expect(validateUpload("notes.txt", 4, new Uint8Array([0x00, 0x01, 0x02, 0x03])).ok).toBe(false);
    // oversize
    const big = new Uint8Array(MAX_FILE_BYTES + 1);
    big[0] = 0x25; big[1] = 0x50; big[2] = 0x44; big[3] = 0x46;
    expect(validateUpload("big.pdf", big.length, big).ok).toBe(false);
    // docx must be zip container
    const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
    expect(validateUpload("doc.docx", zip.length, zip).ok).toBe(true);
    expect(validateUpload("doc.docx", fakePdf.length, fakePdf).ok).toBe(false);
  });

  it("chunks pages with page/section references and finds citations by keyword", () => {
    const pages = [
      { page: 1, section: null, text: "The payment terms are net 30 days from the invoice date. Late fees apply." },
      { page: 2, section: null, text: "Termination requires 90 days written notice to the counterparty." },
    ];
    const chunks = chunkPages(pages);
    expect(chunks.length).toBe(2);
    const rows = chunks.map((c, i) => ({
      id: `c${i}`, workspaceId: "w", ownerId: "u", createdAt: "", updatedAt: "", deletedAt: null,
      fileId: "f1", index: c.index, page: c.page, section: c.section, text: c.text, filename: "contract.pdf",
    })) as Array<FileChunkRecord & { filename: string }>;
    const results = searchChunks("payment terms invoice", rows);
    expect(results.length).toBeGreaterThan(0);
    expect(results[0].page).toBe(1);
    expect(formatCitations(results)).toContain("contract.pdf, p.1");
  });

  it("stores parsed chunks and retrieves citations only for the owner (private by default)", async () => {
    const { store, actor, owner } = await setup();
    const file = await registerIncomingFile(store, actor, {
      filename: "contract.txt",
      mime: "text/plain",
      size: 120,
      kind: "text",
      storagePath: "w/u/f.txt",
      firstBytes: new TextEncoder().encode("The payment terms are net 30 days."),
    });
    expect(file.classification).toBe("sensitive"); // unknown defaults to sensitive / personal
    await storeParsedFile(store, actor, file, [{ page: null, section: null, text: "The payment terms are net 30 days from the invoice date." }], chunkPages([{ page: null, section: null, text: "The payment terms are net 30 days from the invoice date." }]));
    const cites = await retrieveCitations(store, actor, "payment terms invoice");
    expect(cites.length).toBe(1);
    expect(cites[0].filename).toBe("contract.txt");

    // A trusted user cannot retrieve the owner's private files
    const { inviteTrustedUser, acceptInvitation } = await import("../test-helpers");
    const { token } = await inviteTrustedUser(store, actor as never, { email: "t@g.co" });
    void owner;
    const accepted = await acceptInvitation(store, { token, displayName: "T", password: "AnotherLongPass123" });
    const trusted = await toActorForTest(store, accepted.user.id);
    await expect(getFileForActor(store, trusted, file.id)).rejects.toMatchObject({ code: ErrorCodes.FORBIDDEN });
    const trustedCites = await retrieveCitations(store, trusted, "payment terms invoice");
    expect(trustedCites.length).toBe(0);
  });

  it("deleting a file removes chunks from retrieval and marks it deleted", async () => {
    const { store, actor } = await setup();
    const file = await registerIncomingFile(store, actor, {
      filename: "a.txt", mime: "text/plain", size: 10, kind: "text", storagePath: "k", firstBytes: new TextEncoder().encode("hello world"),
    });
    const pages = [{ page: null, section: null, text: "confidential payment schedule" }];
    await storeParsedFile(store, actor, file, pages, chunkPages(pages));
    expect((await retrieveCitations(store, actor, "payment schedule")).length).toBe(1);
    const res = await deleteFileCompletely(store, actor, file.id);
    expect(res.deletedChunks).toBe(1);
    expect((await retrieveCitations(store, actor, "payment schedule")).length).toBe(0);
    await expect(getFileForActor(store, actor, file.id)).rejects.toMatchObject({ code: ErrorCodes.NOT_FOUND });
  });

  it("upload alone never executes anything and asking goes through the gateway", async () => {
    const { store, actor } = await setup();
    const file = await registerIncomingFile(store, actor, {
      filename: "notes.txt", mime: "text/plain", size: 50, kind: "text", storagePath: "k", firstBytes: new TextEncoder().encode("Notes about the public library opening hours."),
    });
    // No parsing/chunking happened yet: no citations exist
    expect((await retrieveCitations(store, actor, "library hours")).length).toBe(0);
    const pages = [{ page: null, section: null, text: "The public library opens at 9am and closes at 8pm Monday to Saturday." }];
    await storeParsedFile(store, actor, file, pages, chunkPages(pages));
    const result = await askAboutFiles(store, actor, { question: "When does the library open?" }, { env: ENV });
    expect("answer" in result).toBe(true);
    if ("answer" in result) {
      expect(result.citations.length).toBeGreaterThan(0);
      expect(result.answer).toContain("Sources:");
      expect(result.provider).toBe("offline");
    }
  });

  it("quota is enforced per user", async () => {
    const { store, actor } = await setup();
    const big = buildLibraryRecord({
      workspaceId: "w", ownerId: actor.id, filename: "a.txt", mime: "text/plain",
      size: 500 * 1024 * 1024 + 1, kind: "text", classification: "sensitive", storagePath: "k",
    });
    await store.insert<FileRecord>("files", { ...big, workspaceId: actor.workspaceId, ownerId: actor.id });
    await expect(
      registerIncomingFile(store, actor, { filename: "b.txt", mime: "text/plain", size: 10, kind: "text", storagePath: "k2" }),
    ).rejects.toMatchObject({ code: ErrorCodes.QUOTA_EXCEEDED });
  });

  it("restricted secrets in a file request are blocked by the gateway", async () => {
    const { store, actor } = await setup();
    const file = await registerIncomingFile(store, actor, {
      filename: "keys.txt", mime: "text/plain", size: 40, kind: "text", storagePath: "k", firstBytes: new TextEncoder().encode("my keys"),
    });
    const pages = [{ page: null, section: null, text: `API key ${["sk", "proj", "D".repeat(30)].join("-")}` }];
    await storeParsedFile(store, actor, file, pages, chunkPages(pages));
    // With an external provider configured, asking would normally need approval for sensitive content,
    // but secrets are blocked before approval can even be requested.
    const env = { CLETUS_MODE: "demo", CLETUS_APP_SECRET: SECRET, LLM_ALLOWED_PROVIDERS: "openai" };
    const fakeOpenai = { id: "openai", label: "openai", offline: false, models: ["m"], async chat() { throw new Error("must not be called"); } };
    const { OfflineProvider } = await import("../llm/providers");
    const providers = new Map<string, import("../test-helpers").LlmProvider>([["openai", fakeOpenai as never], ["offline", new OfflineProvider()]]);
    await expect(askAboutFiles(store, actor, { question: "What is the API key?" }, { env, providers: providers as never })).rejects.toMatchObject({
      code: ErrorCodes.RESTRICTED_SECRET_BLOCKED,
    });
  });
});
