import { NextResponse } from "next/server";
import { CletusError, ErrorCodes, isCletusError, log, newCorrelationId } from "@cletus/core";

export interface ApiErrorBody {
  error: { code: string; message: string; correlationId: string; details?: unknown };
}

export function jsonOk<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data as object, init);
}

export function jsonError(err: unknown, correlationId: string): NextResponse<ApiErrorBody> {
  if (isCletusError(err)) {
    if (err.status >= 500) log("error", "api.error", { code: err.code, correlationId });
    return NextResponse.json(err.toJSON(correlationId) as ApiErrorBody, { status: err.status });
  }
  log("error", "api.unhandled_error", {
    correlationId,
    message: err instanceof Error ? err.message : String(err),
  });
  const e = new CletusError(ErrorCodes.INTERNAL, "Unexpected server error", 500);
  return NextResponse.json(e.toJSON(correlationId) as ApiErrorBody, { status: 500 });
}

export interface ApiContext {
  correlationId: string;
}

/**
 * Wraps a route handler with correlation IDs, path-param resolution and stable error responses.
 * Dynamic segments are passed as the third argument (`params`).
 * Returning `any` keeps compatibility with Next.js route-type validation for both static and
 * dynamic App Router routes.
 */
export function withApi(
  handler: (req: Request, ctx: ApiContext, params: Record<string, string>) => Promise<Response>,
): any {
  return async (req: Request, routeContext: { params: Promise<Record<string, string>> }): Promise<Response> => {
    const correlationId = newCorrelationId();
    try {
      const params = (await routeContext?.params) ?? {};
      return await handler(req, { correlationId }, params);
    } catch (err) {
      return jsonError(err, correlationId);
    }
  };
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new CletusError(ErrorCodes.VALIDATION, "Request body must be valid JSON");
  }
}

export function getClientIp(req: Request): string | null {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip");
}
