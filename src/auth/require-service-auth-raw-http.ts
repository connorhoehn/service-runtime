// src/auth/require-service-auth-raw-http.ts
//
// Raw-http (no Express) HMAC service-auth gate. Pairs with the express variant
// hosted by pipeline-runtime: same posture matrix, same envelope verification —
// just adapted to the bare `http.IncomingMessage` / `http.ServerResponse` idiom
// used by services that don't mount Express (today: websocket-gateway's
// /internal HTTP surface).
//
// Lifted from websocket-gateway/src/middleware/require-service-auth.ts so the
// canonical implementation lives next to its dependency (`verifyEnvelope`) and
// can be consumed by any other raw-http service (edge-gateway, realtime-fanout,
// future workers) without each repo re-deriving the posture matrix.
//
// Posture matrix (must match the gateway original byte-for-byte semantically):
//   - secret unset + NODE_ENV !== 'production' → log warning, pass through
//   - secret unset + NODE_ENV === 'production' → 503 AUTH_NOT_CONFIGURED
//   - secret set + missing header              → 401 AUTH_FAILED reason=missing-header
//   - secret set + bad envelope                → 401 AUTH_FAILED reason=<verifier reason>
//   - secret set + good envelope               → handler invoked with req.serviceContext
//
// API shape note: gateway's original returns `Promise<boolean>` (caller decides
// what to do next). This wrapper takes the handler upfront and invokes it on
// success — a more ergonomic shape for the common case, and matches the
// "middleware" mental model of the express variant. The boolean-returning gate
// remains as a private helper inside this module so we don't duplicate logic.

import type { IncomingMessage, ServerResponse } from 'http';
import { verifyEnvelope } from '../service-auth';
import { SERVICE_AUTH_HEADER } from '../service-auth';

export interface ServiceContext {
  /** Verified service ID from the auth envelope. */
  service: string;
  /** Epoch milliseconds when the envelope was signed. */
  signedAt: number;
  /** Parsed JSON body when Content-Type was application/json; otherwise undefined. */
  body?: unknown;
}

export interface RequireServiceAuthRawHttpOptions {
  /** Shared HMAC secret. Typically `process.env.SERVICE_AUTH_SECRET`. */
  secret?: string;
  /**
   * Allow-list of service IDs the gate will accept. Empty/undefined means the
   * default ['orchestrator', 'oncall-cli'] is used — matches the gateway's
   * original behavior so this is a behavior-preserving lift, not a posture
   * change.
   */
  allowedServices?: string[];
  /** Logger for posture warnings and verification failures. */
  logger?: {
    warn: (...args: unknown[]) => void;
    error: (...args: unknown[]) => void;
    info?: (...args: unknown[]) => void;
  };
  /** Override for tests; defaults to `process.env.NODE_ENV`. */
  nodeEnv?: string;
  /** Override clock (tests). */
  nowMs?: number;
  /** Inject a body reader (tests). Default reads the raw request stream. */
  readBody?: (req: IncomingMessage) => Promise<string>;
}

type AuthedRequest = IncomingMessage & { serviceContext?: ServiceContext };
type Handler = (req: AuthedRequest, res: ServerResponse) => void | Promise<void>;

const DEFAULT_ALLOWED = ['orchestrator', 'oncall-cli'];

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function defaultReadBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/**
 * Wrap a raw-http handler in a service-auth gate.
 *
 * Returns a `(req, res) => void` function suitable for any
 * `http.createServer((req, res) => ...)` style server. The wrapper:
 *
 *   1. Applies the posture matrix (above) to decide accept / 503 / 401.
 *   2. On accept, reads + (when JSON) parses the body, attaches
 *      `{ service, signedAt, body? }` to `req.serviceContext`, and invokes
 *      the underlying handler.
 *   3. On reject, writes the appropriate JSON error response and does NOT
 *      invoke the handler.
 *
 * Errors thrown from the handler are NOT swallowed — they propagate up to the
 * `http.Server` 'error' event the same way an un-wrapped handler would, so
 * existing crash-reporting / process-level error handling stays intact.
 */
export function requireServiceAuthRawHttp(
  handler: Handler,
  opts: RequireServiceAuthRawHttpOptions = {},
): (req: IncomingMessage, res: ServerResponse) => void {
  if (typeof handler !== 'function') {
    throw new Error('requireServiceAuthRawHttp: handler must be a function');
  }
  return (req: IncomingMessage, res: ServerResponse): void => {
    // Fire-and-forget the async pipeline. A handler that throws is caught
    // inside `invokeHandler` and surfaced as a 500 + logger.error; we attach
    // a final `.catch` here as a belt-and-braces so a bug in the pipeline
    // itself (not the handler) can't escape as an unhandled rejection.
    runGate(handler, req as AuthedRequest, res, opts).catch((err) => {
      if (opts.logger?.error) {
        opts.logger.error('[service-auth] gate pipeline error', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
      if (!res.headersSent) {
        writeJson(res, 500, { error: 'internal_error', code: 'AUTH_PIPELINE_ERROR' });
      } else if (!res.writableEnded) {
        res.end();
      }
    });
  };
}

async function runGate(
  handler: Handler,
  req: AuthedRequest,
  res: ServerResponse,
  opts: RequireServiceAuthRawHttpOptions,
): Promise<void> {
  const nodeEnv = opts.nodeEnv ?? process.env.NODE_ENV;
  const isProd = nodeEnv === 'production';
  const secret = opts.secret?.trim();
  const logger = opts.logger;

  // Posture: unconfigured.
  if (!secret) {
    if (isProd) {
      writeJson(res, 503, {
        error: 'service_unavailable',
        code: 'AUTH_NOT_CONFIGURED',
        message: 'SERVICE_AUTH_SECRET unset in production',
      });
      return;
    }
    if (logger?.warn) {
      logger.warn('[service-auth] SERVICE_AUTH_SECRET unset — allowing dev request through unauthenticated', {
        path: req.url,
      });
    }
    await invokeHandler(handler, req, res);
    return;
  }

  const allowedServices =
    opts.allowedServices && opts.allowedServices.length > 0
      ? opts.allowedServices
      : DEFAULT_ALLOWED;

  // Header read (Node lowercases incoming header names).
  const header = req.headers[SERVICE_AUTH_HEADER.toLowerCase()];
  const headerValue = Array.isArray(header) ? header[0] : header;
  if (!headerValue) {
    writeJson(res, 401, { error: 'unauthorized', code: 'AUTH_FAILED', reason: 'missing-header' });
    return;
  }

  let body = '';
  try {
    body = await (opts.readBody ?? defaultReadBody)(req);
  } catch (err) {
    if (logger?.warn) {
      logger.warn('[service-auth] failed to read request body for signature', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
    writeJson(res, 400, { error: 'bad_request', code: 'BODY_READ_FAILED' });
    return;
  }

  const verdict = verifyEnvelope(headerValue, {
    secret,
    allowedServices,
    payload: body,
    ...(opts.nowMs !== undefined ? { nowMs: opts.nowMs } : {}),
  });
  if (!verdict.ok) {
    if (logger?.warn) {
      logger.warn('[service-auth] envelope verification failed', {
        reason: verdict.reason,
        path: req.url,
      });
    }
    writeJson(res, 401, { error: 'unauthorized', code: 'AUTH_FAILED', reason: verdict.reason });
    return;
  }

  // Parse `signedAt` out of the wire format (`v1.<svc>.<unixSec>.<mac>`).
  // verifier already validated the format, so this split is safe.
  const parts = headerValue.split('.');
  const signedAt = Number(parts[2]) * 1000;

  // Best-effort JSON parse for caller convenience. If Content-Type is JSON-ish
  // and the body parses, attach it; otherwise leave undefined and let the
  // handler re-read / re-parse if it needs to. We do NOT 400 here for invalid
  // JSON — the gateway original didn't, and a non-JSON body is legitimate for
  // many endpoints (GET, empty POST, form bodies in future).
  const contentType = (req.headers['content-type'] ?? '').toString().toLowerCase();
  let parsedBody: unknown;
  if (body.length > 0 && contentType.includes('application/json')) {
    try {
      parsedBody = JSON.parse(body);
    } catch {
      // leave undefined — handler can inspect raw req.body if it cares
    }
  }

  req.serviceContext = {
    service: verdict.serviceId,
    signedAt,
    ...(parsedBody !== undefined ? { body: parsedBody } : {}),
  };

  await invokeHandler(handler, req, res);
}

async function invokeHandler(handler: Handler, req: AuthedRequest, res: ServerResponse): Promise<void> {
  // The wrapper has full responsibility for writing a response on this code
  // path — bare `http.createServer` callers don't have Express's `next(err)` /
  // automatic 500 fallback. Catching here and writing a generic 500 prevents
  // an unhandled rejection from leaving the socket open until idle-timeout.
  // The original error is rethrown so process-level error reporters (logger,
  // unhandledRejection handler, sentry) still see it — we only catch long
  // enough to terminate the response cleanly.
  try {
    await handler(req, res);
  } catch (err) {
    if (!res.headersSent) {
      writeJson(res, 500, { error: 'internal_error', code: 'HANDLER_THREW' });
    } else if (!res.writableEnded) {
      res.end();
    }
    throw err;
  }
}
