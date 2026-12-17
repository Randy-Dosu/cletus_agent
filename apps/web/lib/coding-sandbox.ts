import { Sandbox, type Command } from "@vercel/sandbox";

/**
 * Runs are disposable and have no network, credentials, or mounted host files.
 * This is not yet a repository-connected coding agent.
 */
export async function withCodingSandbox<T>(work: (sandbox: Sandbox) => Promise<T>): Promise<T> {
  const sandbox = await Sandbox.create({
    persistent: false,
    timeout: 120_000,
    resources: { vcpus: 1 },
    networkPolicy: "deny-all",
  });
  try {
    return await work(sandbox);
  } finally {
    await sandbox.stop();
  }
}

export type CodeLanguage = "javascript" | "python";
export const MAX_CODE_BYTES = 32_000;
const MAX_OUTPUT_BYTES = 24_000;

/** Execute one explicitly selected code block, not an arbitrary host command. */
export async function runCodeInSandbox(language: CodeLanguage, code: string) {
  if ((language !== "javascript" && language !== "python") || typeof code !== "string" || !code.trim() || Buffer.byteLength(code, "utf8") > MAX_CODE_BYTES) {
    throw new Error("Unsupported language or code exceeds 32 KB");
  }
  return withCodingSandbox(async (sandbox) => {
    const filename = language === "python" ? "snippet.py" : "snippet.js";
    await sandbox.writeFiles([{ path: filename, content: Buffer.from(code, "utf8") }]);
    const command = await sandbox.runCommand({ cmd: language === "python" ? "python3" : "node", args: [filename], detached: true, timeoutMs: 20_000 });
    return collectCommandOutput(command);
  });
}


async function collectCommandOutput(command: Command) {
  const output: string[] = [];
  let used = 0;
  let truncated = false;
  for await (const log of command.logs()) {
    const bytes = Buffer.from(log.data);
    const remaining = MAX_OUTPUT_BYTES - used;
    if (remaining > 0) output.push(bytes.subarray(0, remaining).toString("utf8"));
    used += Math.min(bytes.length, Math.max(remaining, 0));
    if (bytes.length > remaining || used >= MAX_OUTPUT_BYTES) {
      truncated = true;
      await command.kill("SIGKILL").catch(() => undefined);
      break;
    }
  }
  const result = await command.wait();
  return { output: output.join(""), exitCode: result.exitCode, truncated };
}

export type ProjectTestCommand = "node-test" | "npm-test" | "python-unittest" | "list" | "read" | "edit" | "command";

// Extraction happens inside the microVM, never on the web server's filesystem.
// Reject unsafe names and special files, cap entries and decompressed data, and
// do not let an archive overwrite the extraction script or escape its directory.
const EXTRACT_PROJECT = String.raw`
import os, pathlib, stat, sys, zipfile
root = pathlib.Path('project').resolve()
root.mkdir()
total = 0
seen = set()
with zipfile.ZipFile('project.zip') as archive:
    entries = archive.infolist()
    if not entries or len(entries) > 300:
        raise ValueError('Project archive must contain 1 to 300 entries')
    files = [e for e in entries if not e.is_dir()]
    parts = [pathlib.PurePosixPath(e.filename).parts for e in files]
    markers = {'package.json', 'pyproject.toml', 'requirements.txt', 'setup.py', 'Cargo.toml', 'go.mod', 'Makefile'}
    strip = bool(parts) and all(len(p) > 1 and p[0] == parts[0][0] for p in parts) and any(len(p) == 2 and p[1] in markers for p in parts)
    for entry in entries:
        name = entry.filename
        if chr(92) in name or chr(0) in name or name.startswith('/') or ':' in name:
            raise ValueError('Unsafe archive path')
        raw = pathlib.PurePosixPath(name).parts
        if not raw or any(p in ('.', '..') for p in raw) or stat.S_ISLNK(entry.external_attr >> 16):
            raise ValueError('Unsafe archive entry')
        if strip and raw[0] == parts[0][0]: raw = raw[1:]
        if not raw: continue
        if any(p in ('.git', '.hg', '.svn') for p in raw): continue
        target = root.joinpath(*raw)
        key = '/'.join(raw)
        if not target.is_relative_to(root) or key in seen:
            raise ValueError('Invalid or duplicate archive entry')
        seen.add(key)
        if entry.is_dir():
            target.mkdir(parents=True, exist_ok=True)
            continue
        if entry.file_size > 4 * 1024 * 1024:
            raise ValueError('Project file exceeds 4 MB')
        total += entry.file_size
        if total > 20 * 1024 * 1024:
            raise ValueError('Project expands beyond 20 MB')
        target.parent.mkdir(parents=True, exist_ok=True)
        written = 0
        with archive.open(entry) as source, target.open('xb') as dest:
            while True:
                chunk = source.read(65536)
                if not chunk: break
                written += len(chunk)
                if written > entry.file_size or written > 4 * 1024 * 1024:
                    raise ValueError('Invalid uncompressed size')
                dest.write(chunk)
print('Project extracted safely')
`;

const INSPECT_PROJECT = String.raw`
import os, pathlib, sys
root = pathlib.Path('.').resolve()
def safe(path):
    parts = path.relative_to(root).parts
    return not any(p.lower().startswith('.env') or p.lower() in ('.git', '.hg', '.svn', 'node_modules') or p.lower().endswith(('.pem', '.key', '.p12', '.pfx')) for p in parts)
if sys.argv[1] == 'list':
    for path in sorted(root.rglob('*')):
        if path.is_file() and not path.is_symlink() and safe(path): print(path.relative_to(root))
elif sys.argv[1] == 'read':
    path = (root / sys.argv[2]).resolve()
    if not path.is_relative_to(root) or path == root or not path.is_file() or not safe(path):
        raise ValueError('File is unavailable or excluded')
    with path.open('rb') as source: data = source.read(12001)
    if len(data) > 12000 or bytes([0]) in data:
        raise ValueError('File must be UTF-8 text and no larger than 12 KB')
    print(data.decode('utf-8', 'strict'), end='')
else: raise ValueError('Unsupported action')
`;

const EDIT_PROJECT = String.raw`
import pathlib, sys, zipfile
root = pathlib.Path('.').resolve()
path = (root / sys.argv[1]).resolve()
parts = path.relative_to(root).parts if path.is_relative_to(root) else ()
if not parts or not path.is_file() or path.is_symlink() or any(p.lower().startswith('.env') or p.lower() in ('.git', '.hg', '.svn', 'node_modules') or p.lower().endswith(('.pem', '.key', '.p12', '.pfx')) for p in parts):
    raise ValueError('File is unavailable or excluded')
with path.open('rb') as f: old = f.read(12001)
if len(old) > 12000 or bytes([0]) in old: raise ValueError('File must be UTF-8 text and no larger than 12 KB')
old.decode('utf-8', 'strict')
path.write_bytes(pathlib.Path('../replacement.txt').read_bytes())
with zipfile.ZipFile('../edited-project.zip', 'w', zipfile.ZIP_DEFLATED) as archive:
    for entry in sorted(root.rglob('*')):
        if entry.is_file() and not entry.is_symlink(): archive.write(entry, entry.relative_to(root).as_posix())
print('Edited ZIP is ready. The original upload is unchanged.')
`;

/** Run an explicitly selected test command against one owner-authorized ZIP. */
export async function runUploadedProjectTests(zip: Buffer, test: ProjectTestCommand, filePath?: string, options?: { content?: string; command?: string }) {
  if (!Buffer.isBuffer(zip) || zip.length < 4 || zip.length > 10 * 1024 * 1024 || zip.readUInt32LE(0) !== 0x04034b50) throw new Error("A ZIP file of up to 10 MB is required");
  const selected = {
    "node-test": { cmd: "node", args: ["--test"] },
    "npm-test": { cmd: "npm", args: ["test"] },
    "python-unittest": { cmd: "python3", args: ["-m", "unittest", "discover"] },
    "list": { cmd: "python3", args: ["-c", INSPECT_PROJECT, "list"] },
    "read": { cmd: "python3", args: ["-c", INSPECT_PROJECT, "read", filePath || ""] },
    "edit": { cmd: "python3", args: ["-c", EDIT_PROJECT, filePath || ""] },
    "command": { cmd: "sh", args: ["-c", options?.command || ""] },
  } as const;
  if (!Object.hasOwn(selected, test)) throw new Error("Unsupported project action");
  if ((test === "read" || test === "edit") && (typeof filePath !== "string" || !filePath || filePath.length > 240 || filePath.startsWith("/") || filePath.includes("\\") || filePath.split("/").some((p) => p === ".." || p === "."))) throw new Error("Invalid project file path");
  if (test === "edit" && (typeof options?.content !== "string" || Buffer.byteLength(options.content, "utf8") > 12_000 || options.content.includes("\0"))) throw new Error("Replacement must be text up to 12 KB");
  if (test === "command" && (typeof options?.command !== "string" || !options.command.trim() || Buffer.byteLength(options.command, "utf8") > 2000 || options.command.includes("\0"))) throw new Error("Command must be up to 2 KB");
  return withCodingSandbox(async (sandbox) => {
    await sandbox.writeFiles([
      { path: "project.zip", content: zip },
      { path: "extract-project.py", content: Buffer.from(EXTRACT_PROJECT) },
      ...(test === "edit" ? [{ path: "replacement.txt", content: Buffer.from(options!.content!, "utf8") }] : []),
    ]);
    const extract = await sandbox.runCommand({ cmd: "python3", args: ["extract-project.py"], detached: true, timeoutMs: 20_000 });
    const extracted = await collectCommandOutput(extract);
    if (extracted.exitCode !== 0 || extracted.truncated) return { phase: "extract" as const, ...extracted };
    const target = selected[test];
    const cmd = await sandbox.runCommand({ cmd: target.cmd, args: [...target.args], cwd: `${sandbox.cwd}/project`, detached: true, timeoutMs: 30_000 });
    const result = await collectCommandOutput(cmd);
    if (test === "edit" && result.exitCode === 0 && !result.truncated) {
      const edited = await sandbox.readFileToBuffer({ path: "edited-project.zip" });
      if (!edited) throw new Error("Edited ZIP unavailable");
      if (edited.length > 3 * 1024 * 1024) return { phase: "edit" as const, output: "Edited ZIP exceeds the 3 MB download limit.", exitCode: 1, truncated: false };
      return { phase: "edit" as const, ...result, archive: edited.toString("base64") };
    }
    return { phase: (test === "list" || test === "read" ? "inspect" : test === "edit" ? "edit" : "test") as "inspect" | "test" | "edit", ...result };
  });
}
