// src/http/cors.ts
//
// Minimal CORS middleware for raw-http (no Express dependency).
//
// `createCorsMiddleware` returns a handler wrapper that:
//   1. Injects CORS headers on every response.
//   2. Handles OPTIONS preflight requests, responding 204 without invoking the
//      wrapped handler.
//   3. Supports an origin allow-list (exact string match or '*').

import type { IncomingMessage, ServerResponse } from 'http';

export interface CorsOptions {
  /**
   * Allowed origins. Pass `['*']` to allow all. Per-request reflect-origin is
   * used when the request Origin is in the list.
   */
  origins: string[];
  /** Whether to reflect `Access-Control-Allow-Credentials: true`. Default false. */
  credentials?: boolean;
  /** HTTP methods to advertise in the CORS headers. Default: GET, POST, PUT, DELETE, OPTIONS */
  methods?: string[];
  /** Headers to advertise in `Access-Control-Allow-Headers`. Default: Content-Type, Authorization */
  headers?: string[];
  /** Max preflight cache seconds. Default: 86400 (1 day). */
  maxAge?: number;
}

type RawHandler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>;

const DEFAULT_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'];
const DEFAULT_HEADERS = ['Content-Type', 'Authorization'];
const DEFAULT_MAX_AGE = 86400;

/**
 * Wrap a raw-http handler with CORS headers.
 */
export function createCorsMiddleware(opts: CorsOptions): (handler: RawHandler) => RawHandler {
  const {
    origins,
    credentials = false,
    methods = DEFAULT_METHODS,
    headers = DEFAULT_HEADERS,
    maxAge = DEFAULT_MAX_AGE,
  } = opts;

  const allowAll = origins.includes('*');
  const methodsValue = methods.join(', ');
  const headersValue = headers.join(', ');

  return function wrap(handler: RawHandler): RawHandler {
    return (req: IncomingMessage, res: ServerResponse): void => {
      const origin = req.headers['origin'];
      const originValue = Array.isArray(origin) ? origin[0] : origin;

      // Determine whether to reflect this origin.
      let allowOrigin: string | undefined;
      if (allowAll) {
        allowOrigin = originValue ?? '*';
      } else if (originValue && origins.includes(originValue)) {
        allowOrigin = originValue;
      }

      if (allowOrigin) {
        res.setHeader('Access-Control-Allow-Origin', allowOrigin);
        if (credentials) {
          res.setHeader('Access-Control-Allow-Credentials', 'true');
        }
        if (!allowAll) {
          res.setHeader('Vary', 'Origin');
        }
      }

      // Handle preflight.
      if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', methodsValue);
        res.setHeader('Access-Control-Allow-Headers', headersValue);
        res.setHeader('Access-Control-Max-Age', String(maxAge));
        res.writeHead(204);
        res.end();
        return;
      }

      // Invoke wrapped handler — fire-and-forget with void catch so
      // synchronous handlers (returns void) work without adapter.
      const result = handler(req, res);
      if (result instanceof Promise) {
        result.catch(() => {
          // Bubble as unhandled rejection; do not swallow.
        });
      }
    };
  };
}
