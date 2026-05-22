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

import pino, { Logger, LoggerOptions } from 'pino';
import { getCurrentRequestContext } from './context/request-context';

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
export function createLogger(opts: CreateLoggerOptions): Logger {
  if (!opts || typeof opts !== 'object') {
    throw new Error('createLogger: opts is required');
  }
  if (!opts.service || !opts.service.trim()) {
    throw new Error('createLogger: service name must be a non-empty string');
  }
  if (opts.level !== undefined && (typeof opts.level !== 'string' || !opts.level.trim())) {
    throw new Error('createLogger: level must be a non-empty string when provided');
  }
  if (
    opts.context !== undefined &&
    (opts.context === null || typeof opts.context !== 'object' || Array.isArray(opts.context))
  ) {
    throw new Error('createLogger: context must be a plain object when provided');
  }
  const level = opts.level ?? process.env.LOG_LEVEL ?? 'info';
  const isDev = process.env.NODE_ENV === 'development';

  const baseFields: Record<string, unknown> = { service: opts.service };
  if (opts.context) {
    for (const [k, v] of Object.entries(opts.context)) {
      baseFields[k] = v;
    }
  }

  const baseOptions: LoggerOptions = {
    level,
    base: baseFields,
    timestamp: pino.stdTimeFunctions.isoTime,
  };

  let baseLogger: Logger;

  if (isDev) {
    let prettyTransport: LoggerOptions['transport'];
    try {
      // try-require pino-pretty; if not installed, fall back to JSON.
      require.resolve('pino-pretty');
      prettyTransport = {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      };
    } catch {
      prettyTransport = undefined;
    }
    baseLogger = prettyTransport
      ? pino({ ...baseOptions, transport: prettyTransport })
      : pino(baseOptions);
  } else {
    baseLogger = pino(baseOptions);
  }

  if (!opts.autoEnrichFromContext) {
    return baseLogger;
  }

  // Wrap the logger so each call auto-enriches with the active RequestContext.
  const enrichedMethods = new Set(['debug', 'info', 'warn', 'error', 'trace', 'fatal']);
  return new Proxy(baseLogger, {
    get(target, prop: string) {
      if (enrichedMethods.has(prop) && typeof (target as any)[prop] === 'function') {
        return (...args: unknown[]) => {
          const ctx = getCurrentRequestContext();
          if (ctx) {
            const child = target.child({
              correlationId: ctx.correlationId,
              ...(ctx.userId !== undefined ? { userId: ctx.userId } : {}),
            });
            (child as any)[prop](...args);
          } else {
            (target as any)[prop](...args);
          }
        };
      }
      return (target as any)[prop];
    },
  }) as Logger;
}

// --------------------------------------------------------------------
// Health handler
// --------------------------------------------------------------------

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

// Minimal duck-typed request/response shapes so we don't drag in
// express types. Both Node's http and express satisfy these.
export interface MinimalRequest {
  url?: string;
  method?: string;
}

export interface MinimalResponse {
  status: (code: number) => MinimalResponse;
  json: (body: unknown) => MinimalResponse | void;
}

const DEFAULT_TIMEOUT_MS = 5000;

/**
 * Run a single HealthCheck with a hard timeout. Always resolves — never
 * throws — so one slow dep can't hang the whole probe.
 */
async function runCheckWithTimeout(
  check: HealthCheck,
  globalTimeoutMs: number,
): Promise<HealthCheckReport> {
  const timeoutMs = check.timeoutMs ?? globalTimeoutMs;
  const start = Date.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    const result = await Promise.race<HealthCheckResult>([
      check.check(),
      new Promise<HealthCheckResult>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error(`health check '${check.name}' timed out after ${timeoutMs}ms`)),
          timeoutMs,
        );
      }),
    ]);
    const durationMs = typeof result.durationMs === 'number' ? result.durationMs : Date.now() - start;
    const report: HealthCheckReport = {
      name: check.name,
      ok: result.ok === true,
      durationMs,
    };
    if (result.degraded === true && result.ok === true) {
      report.degraded = true;
    }
    if (result.details !== undefined) {
      report.details = result.details;
    }
    return report;
  } catch (err) {
    return {
      name: check.name,
      ok: false,
      durationMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Build an Express-compatible (also raw-http-compatible) handler that
 * runs every configured check in parallel and returns a normalized
 * health JSON body. Returns 200 for healthy/degraded, 503 for unhealthy.
 */
export function makeHealthHandler(
  opts: MakeHealthHandlerOptions,
): (req: MinimalRequest, res: MinimalResponse) => Promise<void> {
  if (!opts.service || !opts.service.trim()) {
    throw new Error('makeHealthHandler: service name must be a non-empty string');
  }
  if (!opts.version || !opts.version.trim()) {
    throw new Error('makeHealthHandler: version must be a non-empty string');
  }
  if (!Array.isArray(opts.checks)) {
    throw new Error('makeHealthHandler: checks must be an array of {name, check}');
  }
  if (opts.timeoutMs !== undefined && (typeof opts.timeoutMs !== 'number' || !Number.isFinite(opts.timeoutMs) || opts.timeoutMs < 0)) {
    throw new Error('makeHealthHandler: timeoutMs must be a finite non-negative number');
  }
  for (const c of opts.checks) {
    if (!c || typeof c !== 'object') {
      throw new Error('makeHealthHandler: every checks[] entry must be an object with {name, check}');
    }
    if (typeof c.name !== 'string' || !c.name.trim()) {
      throw new Error('makeHealthHandler: every checks[] entry must have a non-empty string name');
    }
    if (typeof c.check !== 'function') {
      throw new Error(`makeHealthHandler: check '${c.name}' must have a check function`);
    }
    if (c.timeoutMs !== undefined && (typeof c.timeoutMs !== 'number' || !Number.isFinite(c.timeoutMs) || c.timeoutMs < 0)) {
      throw new Error(`makeHealthHandler: check '${c.name}' timeoutMs must be a finite non-negative number`);
    }
  }
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return async function healthHandler(_req: MinimalRequest, res: MinimalResponse): Promise<void> {
    const reports = await Promise.all(
      opts.checks.map((c) => runCheckWithTimeout(c, timeoutMs)),
    );

    const anyFailed = reports.some((r) => !r.ok);
    const anyDegraded = reports.some((r) => r.degraded === true);
    const status: HealthStatus = anyFailed ? 'unhealthy' : anyDegraded ? 'degraded' : 'healthy';
    const httpCode = status === 'unhealthy' ? 503 : 200;

    const body: HealthBody = {
      service: opts.service,
      version: opts.version,
      status,
      checks: reports,
      timestamp: new Date().toISOString(),
    };

    res.status(httpCode).json(body);
  };
}
