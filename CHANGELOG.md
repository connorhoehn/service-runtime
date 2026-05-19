# Changelog

All notable changes to `@connorhoehn/service-runtime`.

Pre-1.0 — minor bumps may include breaking changes if flagged. Versions
correspond to git tags `vX.Y.Z`.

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
