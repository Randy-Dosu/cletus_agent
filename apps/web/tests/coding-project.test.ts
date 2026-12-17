import { afterEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import JSZip from "jszip";

const { create, stop } = vi.hoisted(() => ({ create: vi.fn(), stop: vi.fn() }));
vi.mock("@vercel/sandbox", () => ({ Sandbox: { create } }));
import { runUploadedProjectTests } from "../lib/coding-sandbox";
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); vi.clearAllMocks(); });
async function extract(zip: Buffer, action: "node-test" | "list" | "read" | "edit" | "command" = "node-test", path?: string, options?: {content?: string; command?: string}) {
  let extractor = "";
  const commands: string[] = [];
  const result = (code = 0, message = "ok") => ({ logs: async function* () { yield { data: message, stream: "stdout" }; }, wait: async () => ({ exitCode: code }), kill: vi.fn() });
  const dir = mkdtempSync(join(tmpdir(), "cletus-project-test-")); dirs.push(dir);
  const box = {
    cwd: "/vercel/sandbox", stop,
    readFileToBuffer: vi.fn(async () => readFileSync(join(dir, "edited-project.zip"))),
    writeFiles: vi.fn(async (files: {path: string; content: Buffer}[]) => {
      for (const file of files) { if (file.path === "extract-project.py") extractor = file.content.toString(); writeFileSync(join(dir, file.path), file.content); }
    }),
    runCommand: vi.fn(async (cmd: {cmd: string; args: string[]}) => {
      commands.push(cmd.cmd + " " + cmd.args.join(" "));
      if (cmd.args[0] === "extract-project.py") {
        const actual = spawnSync("python3", [join(dir, "extract-project.py")], { cwd: dir, encoding: "utf8", timeout: 10_000 });
        return result(actual.status ?? 1, actual.stdout + actual.stderr);
      }
      if (cmd.args[0] === "-c") {
        const actual = spawnSync("python3", cmd.args, { cwd: join(dir, "project"), encoding: "utf8", timeout: 10_000 });
        return result(actual.status ?? 1, actual.stdout + actual.stderr);
      }
      return result();
    }),
  };
  create.mockResolvedValue(box);
  const response = await runUploadedProjectTests(zip, action, path, options);
  return { response, dir, commands, box, extractor };
}
describe("uploaded project safety", () => {
  it("extracts a normal ZIP and runs the chosen command only inside the sandbox", async () => {
    const zip = new JSZip(); zip.file("myproject/src/app.js", "module.exports=1"); zip.file("myproject/test.js", "test"); zip.file("myproject/package.json", "{}");
    const run = await extract(await zip.generateAsync({type: "nodebuffer"}));
    expect(run.response.phase).toBe("test");
    expect(readFileSync(join(run.dir, "project", "src", "app.js"), "utf8")).toBe("module.exports=1");
    expect(run.commands).toEqual(["python3 extract-project.py", "node --test"]);
    expect(run.box.runCommand.mock.calls[1][0]).toMatchObject({ cwd: "/vercel/sandbox/project", timeoutMs: 30_000 });
    expect(stop).toHaveBeenCalled();
  });
  it("rejects traversal and does not run tests", async () => {
    const zip = new JSZip(); zip.file("../escape.txt", "unsafe");
    const run = await extract(await zip.generateAsync({type: "nodebuffer"}));
    expect(run.response.phase).toBe("extract"); expect(run.response.exitCode).not.toBe(0);
    expect(existsSync(join(run.dir, "escape.txt"))).toBe(false);
    expect(run.commands).toEqual(["python3 extract-project.py"]);
  });
  it("rejects symlinks and oversized expanded files", async () => {
    const link = new JSZip(); link.file("link", "target", { unixPermissions: 0o120777 });
    expect((await extract(await link.generateAsync({ type: "nodebuffer", platform: "UNIX" }))).response.phase).toBe("extract");
    const big = new JSZip(); big.file("huge.txt", "x".repeat(4 * 1024 * 1024 + 1));
    expect((await extract(await big.generateAsync({ type: "nodebuffer", compression: "DEFLATE" }))).response.phase).toBe("extract");
  });
  it("lists and reads source while excluding environment files and binaries", async () => {
    const zip = new JSZip(); zip.file("src/app.js", "hello from file"); zip.file(".env", "SECRET"); zip.file("binary.bin", Buffer.from([0, 1, 2]));
    const data = await zip.generateAsync({type: "nodebuffer"});
    const listing = await extract(data, "list");
    expect(listing.response.output).toContain("src/app.js");
    expect(listing.response.output).not.toContain(".env");
    const read = await extract(data, "read", "src/app.js");
    expect(read.response.output).toBe("hello from file");
    expect(read.response.exitCode).toBe(0);
    const hidden = await extract(data, "read", ".env");
    expect(hidden.response.exitCode).not.toBe(0);
    expect(hidden.response.output).not.toContain("SECRET");
    const binary = await extract(data, "read", "binary.bin");
    expect(binary.response.exitCode).not.toBe(0);
  });
  it("edits a copy and returns a ZIP without changing the original", async () => {
    const zip = new JSZip(); zip.file("src/app.js", "original"); zip.file("src/other.js", "untouched");
    const data = await zip.generateAsync({ type: "nodebuffer" });
    const run = await extract(data, "edit", "src/app.js", { content: "updated" });
    expect(run.response.exitCode).toBe(0);
    expect(run.response).toHaveProperty("archive");
    const edited = await JSZip.loadAsync(Buffer.from((run.response as { archive: string }).archive, "base64"));
    expect(await edited.file("src/app.js")!.async("string")).toBe("updated");
    expect(await edited.file("src/other.js")!.async("string")).toBe("untouched");
    expect(await (await JSZip.loadAsync(data)).file("src/app.js")!.async("string")).toBe("original");
    expect((await extract(data, "edit", ".env", { content: "unsafe" })).response.exitCode).not.toBe(0);
  });
  it("passes the explicit shell command only into the network-denied disposable sandbox", async () => {
    const zip = new JSZip(); zip.file("a.txt", "text"); zip.file("b.txt", "text");
    const run = await extract(await zip.generateAsync({ type: "nodebuffer" }), "command", undefined, { command: "printf ok" });
    expect(run.box.runCommand.mock.calls[1][0]).toMatchObject({ cmd: "sh", args: ["-c", "printf ok"], timeoutMs: 30000 });
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ networkPolicy: "deny-all", persistent: false }));
  });
  it("rejects unsupported actions and unsafe read paths before provisioning", async () => {
    await expect(runUploadedProjectTests(Buffer.from([0x50, 0x4b, 3, 4]), "read", "../.env")).rejects.toThrow();
    await expect(runUploadedProjectTests(Buffer.from([0x50, 0x4b, 3, 4]), "unsupported" as never)).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
