# Changelog

All notable changes to `@connorhoehn/service-runtime`.

Pre-1.0 — minor bumps may include breaking changes if flagged. Versions
correspond to git tags `vX.Y.Z`.

## v0.1.29 — 2026-05-19

### Added

- **`writeJson(res, statusCode, body, opts?)`** — write a JSON response on
  a raw `http.ServerResponse`. Sets `Content-Type:
  application/json; charset=utf-8` if not provided. Idempotent on
  `res.writableEnded` (silent no-op) so it's safe to call from a
  catch-all error path that may run after the handler already responded.
- **`writeError(res, statusCode, error, opts?)`** — convenience over
  `writeJson` for the common `{ error, code?, details? }` body shape.
- **`readJsonBody(req, opts?)`** — bounded JSON body reader for raw
  `http.IncomingMessage`. Three guards every raw-http consumer needs:
  - size cap (`maxBytes`, default 1 MB) → throws `JsonBodyTooLargeError`
  - timeout (`timeoutMs`, default 30 000) → throws `JsonBodyTimeoutError`
  - parse failure → throws `JsonBodyParseError` (typed, not bare
    `SyntaxError`)

  Empty body resolves to `null` (JSON convention; avoids the
  `JSON.parse('')` SyntaxError). Cleans up its data/end/error listeners
  and clears its timer on every exit path so it can be safely used in a
  per-request hot path. Returns `unknown` so the caller is forced to
  narrow.

- **`JsonBodyTooLargeError`**, **`JsonBodyParseError`**,
  **`JsonBodyTimeoutError`** — discrete error classes (rather than a
  single error w/ `code` field) so callers can `instanceof`-match the
  specific failure mode without string-matching `.message`.

### Cross-consumer evidence

Pairs with the `requireServiceAuthRawHttp` lift (v0.1.28). Same
posture: keep the canonical helper next to the only other raw-http
helper this package owns.

Sites observed in raw-http consumers today (consolidation
opportunities, not part of this release — adoption is per-consumer):
- gateway `src/realtime-fanout/api-routes.ts` (~23 inline
  `res.end(JSON.stringify(...))` sites)
- gateway `src/server.ts:1606`
- gateway `src/observability/postmortem.ts:97-98`
- managed-nosql-store `src/server/HttpServer.ts` (~7 raw
  `writeHead`+`JSON.stringify` sites)
- managed-nosql-store `src/cluster/antientropy/HttpAntiEntropyServer.ts:189-190`

### Notes

- No runtime dependencies added; pure stdlib (`http`,
  `IncomingMessage`, `ServerResponse`, `Buffer`, `JSON`, `setTimeout`).
- Timer is `.unref()`ed so the process can exit while a slow client is
  mid-request.

## v0.1.28 — 2026-05-19

### Added

- **`requireServiceAuthRawHttp(handler, opts)`** — new export. Raw-http
  (no Express) HMAC service-auth gate that wraps a handler in the same
  posture matrix the gateway has been using inline. Returns a
  `(req, res) => void` wrapper suitable for any
  `http.createServer((req, res) => ...)` style server.

  Posture matrix preserved verbatim from gateway's existing
  `src/middleware/require-service-auth.ts`:
  - dev (no secret) → pass-through, warn-log
  - dev (secret set, bad envelope) → 401 `AUTH_FAILED`
  - prod (no secret) → 503 `AUTH_NOT_CONFIGURED`
  - prod (bad envelope) → 401 `AUTH_FAILED`
  - good envelope → handler invoked with
    `req.serviceContext = { service, signedAt, body? }`

  Pairs with the express variant hosted in `pipeline-runtime`
  (`worker-router.ts#authMiddleware`); both compose this package's
  existing `verifyEnvelope`. Consolidates the cross-service duplication
  flagged in the DC v0.24 round-2 audit so future raw-http consumers
  (edge-gateway, realtime-fanout, future workers) don't re-derive the
  posture matrix.

  Also exports the supporting types:
  - `ServiceContext` — shape stashed on `req` after success
  - `RequireServiceAuthRawHttpOptions` — wrapper options shape

### Notes

- No runtime dependencies added; reuses `verifyEnvelope` +
  `SERVICE_AUTH_HEADER` from `src/service-auth.ts`.
- Wrapper writes a 500 + `logger.error` on handler throw rather than
  leaking an unhandled rejection. The gateway original returned a
  boolean (caller invoked the handler in its own try/catch); the
  ergonomic wrapper API in this lift takes the handler upfront, so it
  also assumes responsibility for closing the socket on a handler bug —
  bare `http.createServer` callers have no Express-style error path.

## Earlier versions

For v0.1.0 through v0.1.27 release history, see `ROADMAP.md` (Phase R0
and R1 checklists).
