import { Sandbox } from "@vercel/sandbox";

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
  });
}
