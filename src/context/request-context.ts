/**
 * AsyncLocalStorage-based request context.
 *
 * Carries correlationId, traceId, userId, and other per-request metadata
 * across the entire request lifetime without threading them as parameters.
 *
 * Usage (Express):
 *   app.use(requestContextMiddleware());
 *   // later, anywhere in the call stack:
 *   const id = getCorrelationId(); // 'abc-123'
 *
 * Usage (raw http):
 *   const handler = withRequestContextRawHttp(myHandler);
 */

import { AsyncLocalStorage } from 'async_hooks';

export interface RequestContext {
  /** X-Correlation-ID header value — always present. */
  correlationId: string;
  /** OTel trace ID. */
  traceId?: string;
  spanId?: string;
  /** From JWT or service-auth. */
  userId?: string;
  /** Calling service identifier. */
  serviceId?: string;
  /** Multi-tenancy hook. */
  tenantId?: string;
  /** ms epoch when the request entered the context. */
  startedAt: number;
  /** Arbitrary per-request metadata. */
  metadata: Map<string, unknown>;
}

const als = new AsyncLocalStorage<RequestContext>();

// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------

export function getCurrentRequestContext(): RequestContext | undefined {
  return als.getStore();
}

export function runWithRequestContext<T>(
  ctx: RequestContext,
  fn: () => Promise<T> | T,
): Promise<T> | T {
  return als.run(ctx, fn);
}

// ---------------------------------------------------------------------------
// Convenience accessors
// ---------------------------------------------------------------------------

export function getCorrelationId(): string | undefined {
  return als.getStore()?.correlationId;
}

export function getUserId(): string | undefined {
  return als.getStore()?.userId;
}

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

export interface RequestContextMiddlewareOptions {
  /** Header name to read (and echo) — default 'x-correlation-id'. */
  correlationHeader?: string;
  /** ID generator — default crypto.randomUUID(). */
  generateId?: () => string;
}

export function requestContextMiddleware(opts?: RequestContextMiddlewareOptions) {
  return (req: any, res: any, next: any): void => {
    const header = opts?.correlationHeader ?? 'x-correlation-id';
    const correlationId: string =
      req.headers[header] ??
      (opts?.generateId ? opts.generateId() : crypto.randomUUID());

    const ctx: RequestContext = {
      correlationId,
      startedAt: Date.now(),
      metadata: new Map(),
    };

    // Echo the correlation ID back to the caller.
    res.setHeader(
      opts?.correlationHeader ?? 'X-Correlation-ID',
      correlationId,
    );

    runWithRequestContext(ctx, () => next());
  };
}

// ---------------------------------------------------------------------------
// Raw-http variant
// ---------------------------------------------------------------------------

export interface WithRequestContextRawHttpOptions {
  correlationHeader?: string;
  generateId?: () => string;
}

export function withRequestContextRawHttp(
  handler: (req: any, res: any) => Promise<void> | void,
  opts?: WithRequestContextRawHttpOptions,
): (req: any, res: any) => Promise<void> {
  return async (req: any, res: any): Promise<void> => {
    const header = opts?.correlationHeader ?? 'x-correlation-id';
    const correlationId: string =
      req.headers?.[header] ??
      (opts?.generateId ? opts.generateId() : crypto.randomUUID());

    const ctx: RequestContext = {
      correlationId,
      startedAt: Date.now(),
      metadata: new Map(),
    };

    res.setHeader(
      opts?.correlationHeader ?? 'X-Correlation-ID',
      correlationId,
    );

    return runWithRequestContext(ctx, () => handler(req, res)) as Promise<void>;
  };
}
