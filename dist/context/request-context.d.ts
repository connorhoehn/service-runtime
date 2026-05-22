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
export declare function getCurrentRequestContext(): RequestContext | undefined;
export declare function runWithRequestContext<T>(ctx: RequestContext, fn: () => Promise<T> | T): Promise<T> | T;
export declare function getCorrelationId(): string | undefined;
export declare function getUserId(): string | undefined;
export interface RequestContextMiddlewareOptions {
    /** Header name to read (and echo) — default 'x-correlation-id'. */
    correlationHeader?: string;
    /** ID generator — default crypto.randomUUID(). */
    generateId?: () => string;
}
export declare function requestContextMiddleware(opts?: RequestContextMiddlewareOptions): (req: any, res: any, next: any) => void;
export interface WithRequestContextRawHttpOptions {
    correlationHeader?: string;
    generateId?: () => string;
}
export declare function withRequestContextRawHttp(handler: (req: any, res: any) => Promise<void> | void, opts?: WithRequestContextRawHttpOptions): (req: any, res: any) => Promise<void>;
//# sourceMappingURL=request-context.d.ts.map