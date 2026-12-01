# Changelog

## 0.8.1 — 2026-12-01 — distributed-core 0.52.0

The distributed-core pin moves from 0.51.2 to 0.52.0 (db7d7299). No code change.

## 0.8.0 — 2026-11-08

- `superviseWorker({ spawn, credential, fence, restart, onExit, shutdown })` in `/work`: keeps one worker child alive. It generalizes the Studio's `local-workers.mjs` (ai-3d-storymaker T22 gap G4).
  - `spawn(ctx)` gets `{ workerId, generation, sessionId, credential, fence, env }`; the handle only needs `pid`, `on('exit')`, `on('error')` and `kill()`, so `child_process.spawn` fits and tests pass fakes.
  - Every generation gets a new HMAC credential and fence token. `verifyCredential(token)` and `isCurrentFence(token, scope?)` accept only the live generation's; `fenceFor(scope)` derives a per-attempt fence bound to it.
  - A failure (non-zero code, signal, spawn error) restarts after `backoffMs * 2^n`, capped by `maxBackoffMs`, up to `restart.max` restarts, then `onExit({ reason: 'gave-up' })`. `resetAfterMs` lets a long run earn its budget back. A code-0 exit and `stop()` never restart.
  - `onExit` runs after every exit (`crashed`, `gave-up`, `stopped`, `exited`) and before a restart is scheduled.
  - `stop()` sends SIGTERM, waits `graceMs` (default 5 s), then SIGKILL, and cancels a pending restart. `shutdown` takes a `createShutdownManager()` (registers `stop`) or an `AbortSignal`.
  - `status()` gives `{ workerId, state, generation, sessionId, pid, restarts, alive, lastExit }`; `on(event)` emits `spawn`, `exit`, `restart`, `gave-up`, `stopped` and `fault`.
- `legacyBodyOnly` on `requireServiceAuthRawHttp` stays in 0.8.0; its removal will be announced ahead of the release that drops it.

## 0.7.3 — 2026-11-07

- `insecureDevMode(env)`, `assertDevShortcutAllowed(shortcut, env)`, `announceInsecureDevMode(env, log)`: the one `INSECURE_DEV_MODE` helper every host reads at start-up (the convention from aws-agentcore `docs/fail-open-audit.md` §2). An unset `NODE_ENV` counts as production. Libraries keep taking plain options; only hosts call this.

## 0.7.2 — 2026-11-07

- Bump distributed-core to 0.51.2 (real rebuilt dist; 0.51.1 consumers ran 0.50.1 code). Webhook signature tests moved to the `t=,sha256=` header.

## 0.7.1 — 2026-11-07

- Bump distributed-core to 0.51.1 (security releases 0.51.0/0.51.1).

## 0.7.0 — 2026-11-07

**Breaking for `requireServiceAuthRawHttp`.** The raw-HTTP gate now verifies
the request-bound envelope and fails closed. Security review fix package 13.
`signEnvelope`, `verifyEnvelope`, `signServiceRequest` and
`verifyServiceRequest` are unchanged.

- **Request binding.** The gate uses `verifyServiceRequest`: the MAC covers
  method, path with query string, body and an `audience` naming the receiver,
  so a captured header no longer replays against another route or another
  service sharing the secret. `audience` is a new option, required whenever a
  secret is configured. TTL is now 60 s and future skew 10 s (was 300 s / 30 s);
  both are options (`ttlSec`, `toleranceSec`).
- **Legacy envelopes for one release.** `legacyBodyOnly: true` also accepts the
  old body-only `signEnvelope(body, …)` header and logs a `DEPRECATED` warning
  once per process for each service still sending it.
  `req.serviceContext.binding` says which form was accepted (`'request'` or
  `'legacy-body'`). The flag will be removed in a later major/minor release,
  announced ahead.
- **Body cap before verification.** The body is read with the new
  `readRawBody` (exported from `./raw-http`, shared with `readJsonBody`):
  `maxBytes` default 1 MiB, `timeoutMs` default 30 s. Over the cap → 413
  `BODY_TOO_LARGE`; timeout → 408. An injected `readBody` is held to the same cap.
- **Fails closed without a secret, whatever `NODE_ENV` says.** No secret → 503
  `AUTH_NOT_CONFIGURED`. The only way through is the explicit development flag
  `SERVICE_AUTH_DISABLED=true` (or `disabled: true`), which is itself refused
  when `NODE_ENV=production`. `nodeEnv` no longer opens anything.
- **Generic 401.** Every refusal (missing header, malformed, stale, unknown
  service, bad signature, replay) is `401 { "error": "SERVICE_AUTH_INVALID" }`.
  The reason goes to `logger.debug` only; the old `code`/`reason` fields are gone.
- **32-byte minimum secret.** A shorter secret (shared, rotated or per-service)
  throws when the gate is constructed. A whitespace-only `secret` string still
  counts as unset.
- **Replay cache.** A header seen before on POST, PUT, PATCH or DELETE is
  refused. `replayWindowSec` defaults to `ttlSec` and entries are always kept
  until the signature itself expires; `0` turns it off. The cache is in-memory
  and process-wide (gates built per request share it), capped at 100 000
  entries (503 `REPLAY_CACHE_FULL` beyond that). It does not span replicas. Two
  identical mutating requests signed in the same second now collide: put a
  request id in the body.
- **Per-service secrets.** `serviceSecrets: { [serviceId]: secret | secret[] }`.
  A service listed there is verified against its own secret only, never the
  shared one. `secret` now also takes a rotation array.
- **`oncall-cli` dropped from the default allow-list**, which is now
  `['orchestrator']` plus the keys of `serviceSecrets`. To admit an operator
  CLI, list it in `allowedServices` and give it its own `serviceSecrets` entry.

### What each consumer must change

- **realtime-examples (gateway internal routes)** — the only direct user of
  the gate, through `guardServiceAuthRawHttp` (`src/middleware/service-auth-guard.ts`).
  Pass `audience` (for example `'realtime-gateway'`) and `legacyBodyOnly: true`
  for the transition; map `SERVICE_AUTH_DEV_OPEN` onto `disabled` (or rename it
  to `SERVICE_AUTH_DISABLED`); make sure `SERVICE_AUTH_SECRET` is at least 32
  bytes. Remove `oncall-cli` from the three allow-lists (`src/server.ts`
  ~2679 and ~2701, `src/realtime-fanout/api-routes.ts` ~1238) unless a real
  CLI exists, and then give it its own secret. Build the gate once per route
  if possible. Update tests that assert on the old 401 `reason` field. Every
  caller of these routes must sign with `signServiceRequest` (or
  `createServiceRequestHeaders`) using the gateway's audience before the flag
  is removed.
- **aws-agentcore middleware internal routes** — `routes/internal-devbox.ts`
  and `routes/internal-work-graph-compute.ts` verify body-only
  `verifyEnvelope`; move them to `verifyServiceRequest` with a per-route
  audience, as `lib/service-auth.ts` already does. Move the body-only signer in
  `work-graph/producer.ts` and every call into the gateway's gated routes to
  `signServiceRequest`. Secrets at least 32 bytes.
- **message-queue** — already verifies request-bound (`src/api/serviceAuth.ts`),
  but copies the old posture: no secret and `NODE_ENV` not `production` lets
  everything through. Fail closed unless an explicit disable flag is set,
  refuse secrets under 32 bytes, add a replay cache for mutating routes, and
  accept per-service secrets keyed by `MQ_SERVICE_AUTH_ALLOWED_SERVICES`.
  Its client and CLI need no signing change.
- **event-catalog** — signs to message-queue with
  `createServiceRequestHeaders`; no code change. Its `MQ_SERVICE_AUTH_SECRET`
  must be at least 32 bytes and, once message-queue takes per-service secrets,
  set to event-catalog's own.
- **platform-api** — verifies body-only `verifyEnvelope` in
  `middleware/serviceOnBehalfOf.ts`, `routes/internal-pipeline-access.ts`,
  `routes/internal-video-sessions.ts`, `routes/internal-work-graph.ts` and
  `pipeline/runAccess.ts`, and signs body-only in
  `pipeline/agent/DevboxAgentClient.ts`, `work-graph/runtime.ts` and
  `routes/agentLoops.ts`. Move each pair to `signServiceRequest` /
  `verifyServiceRequest` with an audience, and use its own per-service secret
  when calling the gateway.

## 0.6.1 — 2026-11-04

Maintenance release. No API-surface change.

- **distributed-core v0.48.0 -> v0.50.1**, pinned at the full sha
  `eea5c874766dea15b8b1f58b969af991b289a42c`. The root symbols this package
  imports (`withSpan`, `context`, `trace`, `assertRequiredInProd` and the
  webhook helpers) are unchanged; consumers that take this release no longer
  nest a 0.48.0 copy.
- **License declared: MIT.** Adds `LICENSE` (shipped in `files`) and
  `"license": "MIT"`, matching the owner's other libraries.

## 0.6.0 — 2026-11-02

Add the dependency-free `work` subpath with callback-driven attempt ownership,
serialized renewals, monotonic send-time deadlines, AbortSignal cancellation
and observed late IO. Extracted from AgentCore's execution guard; host stores
retain conditional-write/fence authority. Existing exports are unchanged.

All notable changes to `@connorhoehn/service-runtime`.

Pre-1.0 — minor bumps may include breaking changes if flagged. Versions
correspond to git tags `vX.Y.Z`.

## v0.5.1 — 2026-10-26

- Fix HTTP drain on early Node 20: connections whose active responses finish during shutdown are closed once idle, without truncating the responses or waiting for the keep-alive timeout.
- Clear shutdown timers when a custom `onDone` returns, stop starting hooks after the overall budget expires, and invoke `onDone` only once even if it throws.
- **Behavior correction:** failed/timed-out hooks still allow remaining cleanup within the budget, but now report exit code 1 instead of a misleading successful exit. Successful drains continue to report 0. No exports or call signatures changed.

## v0.5.0 — 2026-10-25

- Add pure `./capabilities` evaluation and assertion for host-declared adapter requirements. Collect missing, ambiguous and malformed declarations before startup; diagnostics contain identifiers and locations, never adapter configuration.
- Add `./signing`, sharing the existing HTTP HMAC implementation without importing telemetry, loggers or JWT modules. Existing root exports remain available.

## v0.4.1 — 2026-10-14

Maintenance release (lane S1). No API-surface change.

- **distributed-core v0.42.1 -> v0.48.0**, pinned at the full sha
  `077d7594cc412e3153ace47ce0f0b4be60df84d5`. Consumers that take this
  release no longer install a second 0.42.1 copy. The OpenTelemetry
  exporters are optional peers of distributed-core from 0.47; this package
  only uses the tracing API, so it installs none.
- **Changelog backfill (lane S1).** v0.3.3 converged distributed-core onto
  v0.41.0; v0.3.4 moved it to v0.42.0 (SWIM default); v0.4.0 added the
  service-signature binding to HTTP method, path and body (`7a0e338`) and
  shipped with the root re-exports still in place.
- **ROADMAP.md** header refreshed to 0.4.1; the "do not cut v0.4.0 without
  removing root re-exports" item is marked as not followed: 0.4.0 shipped
  with them, and removal is deferred to a later major.

## v0.3.2 — 2026-08-16

Maintenance release. No API-surface change — every export, signature, and
behaviour is identical to v0.3.1.

### Documentation

- **Backfilled `CHANGELOG.md` for v0.2.0 → v0.3.1.** Seven releases had
  shipped with no entry; the file stopped at v0.1.29.
- **`ROADMAP.md`** — header was still claiming "Current version: 0.1.23".
  Refreshed to 0.3.1, added a live consumer table and a release-tag note,
  corrected stale checkboxes (platform-api's logger migration is done;
  Phase R3 is blocked because `edge-gateway` and `realtime-fanout` were
  never created), and added Phase R6 (bootstrap surface, done) and Phase
  R7 (entry-point split, current).
- **`README.md`** — documented 12 modules instead of 3, added the three
  entry points with the v0.4.0 deprecation warning, GitHub-ref install
  instructions, and an accurate adopters table.
- **`CLAUDE.md`** — corrected the "no runtime dependencies beyond pino"
  rule, which had been false since v0.2.0 (`distributed-core`,
  `jsonwebtoken`, `jwks-rsa` are runtime deps); documented
  `createLogger`'s `autoEnrichFromContext` and `ConfigField.validate`,
  both of which existed in code but appeared in no docs.

### Fixed

- Removed a dead `eslint-disable-next-line @typescript-eslint/no-explicit-any`
  in `src/observability/span.ts` — the directive suppressed nothing and
  was itself reported as a warning. Lint is now 0 errors / 13 warnings.

### Release process

`v0.3.0` and `v0.3.1` were tagged on 2026-08-16, months after the commits
landed; until then the newest tag was `v0.2.4` and the subpath entry
points were reachable only by raw SHA. Consumers install by GitHub ref —
**an untagged version is an unreleased version.** Tag at release time.

## v0.3.1 — 2026-05-29

### Changed

- **`distributed-core` dependency** — swapped `file:../distributed-core`
  for `github:connorhoehn/distributed-core#93e891f9d21a5ae3` (DC
  v0.39.0). The `file:` protocol made GitHub installs fail whenever npm
  cloned this package into a temp dir where the sibling checkout wasn't
  present; a SHA pin resolves the same for every consumer. Aligns with
  the rest of the platform (gateway, message-queue, event-catalog,
  operator) on the DC v0.39.0 SHA.

### Notes

- No API-surface change. The Express + raw-http subpaths from v0.3.0 are
  unchanged.

## v0.3.0 — 2026-05-28

### Added

- **Two subpath entry points**, so a consumer can pull in the HTTP flavor
  it actually uses without dragging in the other:
  - `@connorhoehn/service-runtime/express` — `requestContextMiddleware`,
    `requireJwtExpress`, `createCorsMiddlewareExpress` (+ their options
    types)
  - `@connorhoehn/service-runtime/raw-http` — `requireJwt`,
    `requireServiceAuthRawHttp`, `withRequestContextRawHttp`,
    `createCorsMiddleware`, `writeJson`, `writeError`, `readJsonBody`,
    and the three `JsonBody*Error` classes (+ their options types)

  Source files did **not** move. `src/express/index.ts` and
  `src/raw-http/index.ts` are re-export barrels over the existing
  modules, so the split carries no behavioural risk.

### Deprecated

- **Every relocated name is still re-exported from the root barrel**,
  each marked `@deprecated` in JSDoc. **These root re-exports are removed
  in v0.4.0.** Migrate before adopting v0.4.x:

  ```diff
  - import { requireServiceAuthRawHttp, writeJson, readJsonBody }
  -   from '@connorhoehn/service-runtime';
  + import { requireServiceAuthRawHttp, writeJson, readJsonBody }
  +   from '@connorhoehn/service-runtime/raw-http';

  - import { requireJwtExpress, requestContextMiddleware }
  -   from '@connorhoehn/service-runtime';
  + import { requireJwtExpress, requestContextMiddleware }
  +   from '@connorhoehn/service-runtime/express';
  ```

### Notes

- Transport-agnostic exports stay on the root barrel and are **not** part
  of the split: service-auth, observability-base, webhook-signature,
  lifecycle, `observability/span`, `config/load-config`, the JWT verifier
  core (`createJwtVerifier`, `JwtVerifyError`), and the request-context
  accessors.
- `test/subpath-exports.test.ts` asserts every subpath symbol is both
  reachable and `===`-identical to its root re-export, so drift between
  the two barrels fails the suite for as long as the compat shim lives.

## v0.2.4 — 2026-05-22

### Fixed

- **Committed `dist/` was stale — built from a pre-v0.2.1 tree.** It was
  missing `dist/auth/`, `dist/config/`, `dist/context/`, `dist/http/`,
  `dist/lifecycle/`, and `dist/observability/` entirely. Because this
  package installs from a GitHub ref and `prepare` skips the build when
  `dist/index.js` already exists (see v0.2.1), consumers pinning
  v0.2.1–v0.2.3 resolved a build with **no** JWT, CORS, config,
  lifecycle, span, or request-context output — `requireJwtExpress` and
  `runWithRequestContext` were importable in source but absent at
  runtime. Force-rebuilt from clean and force-added every generated file.

### Notes

- The committed `dist/` is load-bearing for this distribution model. Any
  release that changes `src/` must rebuild and commit `dist/` in the same
  commit, or consumers silently get the previous build.

## v0.2.3 — 2026-05-22

### Notes

- Version bump only; no source change. This is the **first tag that
  contains the v0.2.2 request-context work** — see the tag note below.

### Tag note

The `v0.2.2` tag was placed one commit early, on `a496b02`, whose
`package.json` reads `0.2.1`. A consumer pinning `#v0.2.2` therefore gets
0.2.1 and **no** request-context module. Pin `#v0.2.3` or later for
anything described under v0.2.2.

## v0.2.2 — 2026-05-22

### Added

- **`runWithRequestContext(ctx, fn)`** / **`getCurrentRequestContext()`**
  — AsyncLocalStorage-backed per-request context, so a correlation ID
  reaches deep call sites without being threaded through every function
  signature.
- **`getCorrelationId()`** / **`getUserId()`** — convenience accessors
  over the active context.
- **`requestContextMiddleware()`** — Express middleware. Reads
  `x-correlation-id`, generates one when absent, echoes it on the
  response, and binds the context for the rest of the request.
- **`withRequestContextRawHttp(handler)`** — same behaviour for raw
  `http.createServer` consumers, applied by wrapping the handler rather
  than mounting middleware.
- **`createLogger({ autoEnrichFromContext: true })`** — opt-in flag that
  injects `correlationId` and `userId` from the active context into every
  log line. Off by default, so existing log output is unchanged.

### Notes

- 26 new tests (324 total).
- `RequestContext.metadata` is a per-request `Map` for caller scratch
  space; the library itself writes nothing into it.

## v0.2.1 — 2026-05-21

### Added

- **`requireJwtExpress(verifier, opts?)`** — Express variant of
  `requireJwt`. Bearer extraction plus `JwtVerifyError` classification;
  attaches the decoded payload to `req.jwt`, or elsewhere via
  `setUserOn`.
- **`createCorsMiddlewareExpress(opts)`** — Express variant of
  `createCorsMiddleware`, sharing the same `CorsOptions` shape.
- **`express` as an optional peer dependency** (`^4.0.0 || ^5.0.0`), with
  `express@4.21.2` in devDependencies for tests. Optional, so raw-http
  consumers never install it.

### Changed

- **`dist/` is now committed to the repo**, and `prepare` runs the build
  only when `dist/index.js` is absent. Mirrors the realtime-modules
  pattern: npm clones this package into a temp dir for GitHub-ref
  installs, where a `file:`-linked peer isn't available and a build would
  fail. See the v0.2.4 entry for the failure mode this introduced.

### Notes

- 15 new tests (298 total).

## v0.2.0 — 2026-05-21

### Added

Five modules, so new services (edge-gateway, OrgIQ, and successors) can
bootstrap without re-deriving the same primitives per repo:

- **`createJwtVerifier(opts)`**, **`requireJwt(verifier)`**,
  **`JwtVerifyError`** (`src/auth/verify-jwt.ts`) — JWT bearer
  verification against a JWKS endpoint or a static secret. JWKS fetches
  are cached (`cacheMaxAge`, default 10 min). Failures surface as a typed
  `reason`: `missing`, `expired`, `bad-signature`, `wrong-audience`.
  `requireJwt` is the raw-http handler wrapper.
- **`createCorsMiddleware(opts)`** (`src/http/cors.ts`) — raw-http CORS
  with per-request origin reflection and an OPTIONS preflight
  short-circuit.
- **`createShutdownManager(opts?)`**, **`drainHttpServer(server,
  timeoutMs?)`** (`src/lifecycle/graceful-shutdown.ts`) — SIGTERM/SIGINT
  trapping with ordered hook execution. Hooks run **LIFO**, so the last
  registered drains first. `hookTimeoutMs` defaults to 10 s per hook,
  `budgetMs` to 30 s overall before force-exit; `drainHttpServer`
  defaults to a 5 s timeout.
- **`withSpan(...)`**, **`createTracer(name)`**, plus `context` and
  `trace` (`src/observability/span.ts`) — OpenTelemetry spans. `withSpan`
  and the OTel primitives are re-exported from `distributed-core` rather
  than reimplemented, so there is one canonical implementation and
  consumers already on DC migrate transparently.
- **`loadConfig(schema, opts?)`**, **`ConfigValidationError`**
  (`src/config/load-config.ts`) — typed env-var loader over a
  `string | number | boolean | json` field schema. Collects **every**
  validation failure before throwing (`error.errors: string[]`) instead
  of failing on the first, so one boot surfaces the full list of
  misconfigured vars. `requiredEnvVar` gates a field to
  production-required; `validate` takes a per-field predicate returning
  an error string.

### Changed

- **Three runtime dependencies added** — `distributed-core`,
  `jsonwebtoken@9.0.3`, `jwks-rsa@3.2.2`. A deliberate exception to the
  "no runtime dependencies beyond pino" rule: JWKS key fetching and JWT
  signature verification are not worth reimplementing, and the OTel
  surface is owned by distributed-core. All three are exact-pinned.

### Notes

- 283 total tests (up from 264). No changes to existing exports.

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
