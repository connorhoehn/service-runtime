/**
 * Shared observability conventions.
 *
 * One-stop interface for `createLogger` + `makeHealthHandler` so every
 * service in the platform (gateway, platform-api, future split-outs)
 * agrees on the same structured-log shape and the same /health JSON.
 *
 * Why pino?
 *   - platform-api already pins pino in deps; gateway also installs it.
 *   - pino is the stricter standard (typed Logger, child-loggers, fast
 *     JSON output). Gateway's plain-JS `structured-logger.js` already
 *     wraps pino under the hood — adopting this API is mostly removing
 *     the bespoke wrapper.
 *
 * Why this health JSON shape?
 *   - `service` + `version` make every probe self-describing — operators
 *     skimming JSON in a terminal know which service replied.
 *   - `status` is a tri-state enum (`healthy` | `degraded` | `unhealthy`)
 *     so monitoring integrations can distinguish elevated-concern from
 *     outright failure without a breaking change to the response shape.
 *   - `checks[]` carries per-dep `ok` + `durationMs` + `error` so a
 *     dashboard can chart latency per check and surface failure reasons
 *     without re-running the probe.
 *   - `timestamp` is ISO-8601 so it round-trips through any log pipeline.
 *
 * NOT in scope (deferred deliberately):
 *   - Metrics: prom-client is already widely used; a shared metrics
 *     convention should follow a separate audit of label cardinality.
 *   - Tracing: needs a broader OTEL decision (collector? exporter?
 *     sampling?). Defer until a platform OTEL backend is chosen.
 */
import { Logger } from 'pino';
export type { Logger };
export interface CreateLoggerOptions {
    service: string;
    level?: string;
    context?: Record<string, unknown>;
    /**
     * When true, every log call automatically enriches the entry with
     * `correlationId` and `userId` from the active RequestContext (if any).
     * Defaults to false so existing consumers aren't surprised.
     */
    autoEnrichFromContext?: boolean;
}
/**
 * Build a pino logger with the platform-wide base shape:
 *   { service, ...context } merged into every log line.
 *
 * Level defaults to `LOG_LEVEL` env (then 'info'). In NODE_ENV=development
 * we try-require pino-pretty for human-friendly output; production stays
 * pure JSON.
 */
export declare function createLogger(opts: CreateLoggerOptions): Logger;
export interface HealthCheckResult {
    ok: boolean;
    /** When true and ok is also true, the handler emits 'degraded' status. */
    degraded?: boolean;
    details?: unknown;
    durationMs?: number;
}
export interface HealthCheck {
    name: string;
    check: () => Promise<HealthCheckResult>;
    /** Override the global handler timeoutMs for this specific check. */
    timeoutMs?: number;
}
export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy';
export interface HealthCheckReport {
    name: string;
    ok: boolean;
    degraded?: boolean;
    details?: unknown;
    durationMs: number;
    error?: string;
}
export interface HealthBody {
    service: string;
    version: string;
    status: HealthStatus;
    checks: HealthCheckReport[];
    timestamp: string;
}
export interface MakeHealthHandlerOptions {
    service: string;
    version: string;
    checks: HealthCheck[];
    /** Per-check timeout in ms. Defaults to 5000. */
    timeoutMs?: number;
}
export interface MinimalRequest {
    url?: string;
    method?: string;
}
export interface MinimalResponse {
    status: (code: number) => MinimalResponse;
    json: (body: unknown) => MinimalResponse | void;
}
/**
 * Build an Express-compatible (also raw-http-compatible) handler that
 * runs every configured check in parallel and returns a normalized
 * health JSON body. Returns 200 for healthy/degraded, 503 for unhealthy.
 */
export declare function makeHealthHandler(opts: MakeHealthHandlerOptions): (req: MinimalRequest, res: MinimalResponse) => Promise<void>;
//# sourceMappingURL=observability-base.d.ts.map