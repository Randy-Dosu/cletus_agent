import { CletusError, ErrorCodes } from "../errors";
import type { Actor } from "../permissions";
import type { Store } from "../store";
import type { RiskLevel } from "../types";

export interface ToolExecutionContext {
  actor: Actor;
  workspaceId: string;
  store: Store;
  correlationId: string;
  taskId?: string | null;
  stepId?: string | null;
  /** Approval id when a tool call has been explicitly approved. */
  approvalId?: string | null;
  [key: string]: unknown;
}

export interface ToolResult {
  ok: boolean;
  summary: string;
  data?: Record<string, unknown>;
}

export interface ToolDefinition {
  name: string;
  description: string;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  /** Permission scopes required (checked against actor permissions). */
  scopes: string[];
  /** Typed argument validation. Must throw CletusError(VALIDATION) on invalid args. */
  validate: (args: unknown) => Record<string, unknown>;
  execute: (ctx: ToolExecutionContext, args: Record<string, unknown>) => Promise<ToolResult>;
}

const registry = new Map<string, ToolDefinition>();

export function registerTool(def: ToolDefinition): void {
  if (registry.has(def.name)) throw new Error(`Tool already registered: ${def.name}`);
  registry.set(def.name, def);
}

export function getTool(name: string): ToolDefinition | undefined {
  return registry.get(name);
}

export function listTools(): ToolDefinition[] {
  return Array.from(registry.values());
}

export function clearToolsForTest(): void {
  registry.clear();
}

/**
 * Tool gateway: the ONLY way tools are invoked.
 * Checks permission scope, risk level and approval policy before executing.
 * L4 (high-impact) tools are disabled by default in the MVP.
 */
export async function invokeTool(
  ctx: ToolExecutionContext,
  name: string,
  rawArgs: unknown,
  opts: { approved?: boolean; approvalId?: string | null } = {},
): Promise<ToolResult> {
  const tool = registry.get(name);
  if (!tool) throw new CletusError(ErrorCodes.NOT_FOUND, `Unknown tool: ${name}`, 404);

  // Permission scopes
  for (const scope of tool.scopes) {
    if (ctx.actor.role !== "owner" && !ctx.actor.permissions.includes(scope)) {
      throw new CletusError(ErrorCodes.TOOL_DENIED, `Missing scope ${scope} for tool ${name}`, 403);
    }
  }

  // L4 disabled by default in MVP
  if (tool.riskLevel === "L4") {
    throw new CletusError(ErrorCodes.TOOL_DENIED, "L4 high-impact tools are disabled by default in the MVP", 403);
  }

  // Approval gate
  if (tool.requiresApproval && !opts.approved) {
    throw new CletusError(ErrorCodes.APPROVAL_REQUIRED, `Tool ${name} requires explicit approval (${tool.riskLevel})`, 403);
  }

  const args = tool.validate(rawArgs);
  return tool.execute({ ...ctx, approvalId: opts.approvalId ?? ctx.approvalId ?? null }, args);
}
