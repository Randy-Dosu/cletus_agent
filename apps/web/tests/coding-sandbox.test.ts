import { beforeEach, describe, expect, it, vi } from "vitest";

const { create, stop } = vi.hoisted(() => ({ create: vi.fn(), stop: vi.fn() }));
vi.mock("@vercel/sandbox", () => ({ Sandbox: { create } }));
import { withCodingSandbox } from "../lib/coding-sandbox";

describe("coding sandbox foundation", () => {
  beforeEach(() => { create.mockReset(); stop.mockReset(); create.mockResolvedValue({ stop }); });
  it("uses an isolated, short-lived sandbox and stops it", async () => {
    expect(await withCodingSandbox(async () => "done")).toBe("done");
    expect(create).toHaveBeenCalledWith({ persistent: false, timeout: 120_000, resources: { vcpus: 1 }, networkPolicy: "deny-all" });
    expect(stop).toHaveBeenCalledOnce();
  });
  it("stops the sandbox even when work fails", async () => {
    await expect(withCodingSandbox(async () => { throw new Error("failed"); })).rejects.toThrow("failed");
    expect(stop).toHaveBeenCalledOnce();
  });
});

import { runCodeInSandbox } from "../lib/coding-sandbox";
describe("snippet execution", () => {
  beforeEach(() => { create.mockReset(); stop.mockReset(); });
  it("writes code to an ephemeral sandbox, runs only the selected runtime, and captures exit status", async () => {
    const command = { logs: async function* () { yield { stream: "stdout", data: "hello\n" }; }, wait: vi.fn().mockResolvedValue({ exitCode: 0 }), kill: vi.fn() };
    const writeFiles = vi.fn(), runCommand = vi.fn().mockResolvedValue(command);
    create.mockResolvedValue({ stop, writeFiles, runCommand });
    await expect(runCodeInSandbox("javascript", "console.log('hello')")).resolves.toEqual({ output: "hello\n", exitCode: 0, truncated: false });
    expect(writeFiles).toHaveBeenCalledWith([{ path: "snippet.js", content: Buffer.from("console.log('hello')") }]);
    expect(runCommand).toHaveBeenCalledWith({ cmd: "node", args: ["snippet.js"], detached: true, timeoutMs: 20_000 });
    expect(stop).toHaveBeenCalledOnce();
  });
  it("kills a run exceeding the output limit", async () => {
    const command = { logs: async function* () { yield { stream: "stdout", data: "x".repeat(25_000) }; }, wait: vi.fn().mockResolvedValue({ exitCode: 137 }), kill: vi.fn().mockResolvedValue(undefined) };
    create.mockResolvedValue({ stop, writeFiles: vi.fn(), runCommand: vi.fn().mockResolvedValue(command) });
    const result = await runCodeInSandbox("python", "print('x')");
    expect(result.output.length).toBe(24_000);
    expect(result.truncated).toBe(true);
    expect(command.kill).toHaveBeenCalledWith("SIGKILL");
    expect(stop).toHaveBeenCalledOnce();
  });
  it("rejects oversized code before starting a sandbox", async () => {
    await expect(runCodeInSandbox("javascript", "x".repeat(32_001))).rejects.toThrow();
    expect(create).not.toHaveBeenCalled();
  });
});
