# Constitution: service-runtime

## agent-hub retired (2026-08-16)

This repo was previously coordinated through `agent-hub`. That system was
retired on 2026-08-16: the server is gone, the MCP registration removed, and
`~/.agent-hub` (task database, handoffs, blockers) deleted. Do not look for
hub tasks, do not attempt to register/heartbeat, and do not call
`mcp__agent-hub__*` tools — they no longer exist. `hub#<id>` references in
docs and commit history are historical breadcrumbs, not live tickets.
Current state and open work live in this repo (constitution/roadmap/CHANGELOG).

> A living document. Edit deliberately and explain the reason in commit messages.
> Workers re-read this on every `/clear` between tasks; it is the north star
> when no task has been dispatched and self-driven work needs to be chosen.

## Mission

Be the authoritative shared runtime library for every service in the platform.
Own the three cross-cutting primitives that every service needs at boot and on
every hot path: service-to-service authentication, structured observability
(logging + health checks), and webhook signature verification. Keep the surface
small and the implementation stable — this library's job is to be a
permanently-available, low-churn foundation, not to accumulate features.

## Scope

**This project IS:**
- A TypeScript library (`@connorhoehn/service-runtime`) published as an npm-style
  git dependency.
- The canonical implementation of HMAC-SHA256 service-to-service auth, including
  key-rotation support.
- The canonical pino logger factory and Express-compatible health-check handler.
- The canonical GitHub-style webhook signature helpers.
- The owner of the `SERVICE_AUTH_HEADER` and `CORRELATION_ID_HEADER` constants
  that every service must use for the auth and tracing headers.

**This project IS NOT:**
- A running service. It has no HTTP server, no long-lived process, no Docker image.
- A schema registry. Event schema declarations belong to event-catalog.
- A metrics library. Prometheus instrumentation belongs to each consuming service.
- An OTEL tracing library. Tracing decisions are deferred to a platform-wide
  decision; this library only provides the `createLogger` context field convention.
- A multi-language SDK. TypeScript only. Cross-language is the consuming
  service's problem.

## Cross-platform position

service-runtime is the foundational layer of the seven-service platform topology
established by the 2026-05-13 system audit:

1. **edge-gateway** — stateless WS connection plane.
2. **realtime-fanout** — CRDT / presence / chat.
3. **platform-api** — HTTP CRUD + outbox writer.
4. **pipeline-worker** — durable pipeline execution (split from platform-api).
5. **message-queue** — SQS-style durable backbone.
6. **event-catalog** — event declaration + schema registry.
7. **sfu-cluster** — live-video-streaming mediasoup SFU.

service-runtime is consumed by **all** of them and by `distributed-core` (the
k8s operator library). Every API-surface change here ripples outward. Be
conservative.

Current adopter state (as of v0.1.1):
- **platform-api**: service-auth ✅, webhook-signature ✅, observability-base pending
- **pipeline-worker**: service-auth ✅, observability-base pending
- **websocket-gateway**: all three pending (priority R2 migration)
- **edge-gateway**: pending (M3)
- **realtime-fanout**: pending (M3)
- **live-video-streaming**: webhook-signature possibly (LVS callbacks)

## Principles (non-negotiable)

1. **Small surface, high confidence.** Every exported symbol has a test. No
   export lands without a corresponding test in `test/`.
2. **No runtime dependencies beyond pino (peer).** Keeping deps minimal means
   consumers can trust the dependency graph stays clean.
3. **Additive over breaking.** New exports are additive. Changing or removing
   an existing export requires a deprecation cycle and a blocker for operator
   review.
4. **Timing-safe by default.** Any comparison of secrets, MACs, or signatures
   MUST use `crypto.timingSafeEqual`. Never string-compare security material.
5. **Payload canonicalisation for signed data.** Sorted-key JSON ensures
   structurally-equal bodies sign identically. Never sign `JSON.stringify`
   without canonicalisation.
6. **Linear history.** Commit directly to `main` when tests pass. No
   long-lived branches. Reference hub task IDs in commit bodies.
7. **Version on every API-surface change.** Bump `package.json` (patch/minor/major
   as appropriate), build, push so consumers can pin the new version.

## Anti-goals

- **Don't add a running service.** The library delivers value at import time,
  not at runtime. Resist any temptation to add an HTTP server for "testability"
  or "admin UI."
- **Don't add runtime schema validation (zod, ajv, tRPC, ts-rest).** Schema
  declaration is event-catalog's domain. This library is primitive I/O helpers,
  not business logic.
- **Don't add `prom-client` exports.** Metrics label-cardinality is a
  per-service decision. If a convention emerges, document it; don't code it.
- **Don't add OTEL tracing.** Defer until the platform picks a tracing backend
  and collector.
- **Don't accumulate one-off helpers.** If a utility only serves one consumer,
  it belongs in that consumer's repo. Promote to service-runtime only when two
  or more services need the identical thing.

## Current phase

**Phase R1: Adoption bootstrapping.** Agent context files have just landed
(CLAUDE.md, ROADMAP.md, this file). The code is stable at v0.1.1. The next
priority is migrating platform-api and pipeline-worker onto `createLogger` from
observability-base, and migrating websocket-gateway (the largest single
migration, 3–5 call sites).

See `ROADMAP.md` for R0 → R5 progression.

## Self-driven backlog (in priority order, ranked)

When the dispatched queue is empty AND no unread handoffs are open, draw from
these. Each item must still satisfy the "Good-enhancement criteria" below.

1. **Add `pino-pretty` as devDependency** (~2 LOC in package.json + lock update).
   `createLogger` already try-requires pino-pretty in dev mode, but it is NOT
   in devDependencies. Any developer or CI step that runs in dev mode silently
   falls back to JSON. Fix: `npm install --save-dev pino-pretty` + lock update.

2. **Add `CORRELATION_ID_HEADER` header usage test** (~15 LOC).
   `CORRELATION_ID_HEADER` is exported but no test asserts the exact string
   value (`x-correlation-id`). If a consumer hard-codes the string and
   this constant drifts, the mismatch is invisible until runtime.

3. **Document env-var conventions in CLAUDE.md** (~30 LOC doc).
   Callers of `signEnvelope`/`verifyEnvelope` each read a different env var for
   the HMAC secret. We need a documented convention (`SERVICE_RUNTIME_AUTH_SECRET`
   or similar) so every adopter reads the same variable and secret rotation is
   predictable.

4. **`makeHealthHandler` `degraded` support** (~50 LOC).
   Status `'degraded'` is reserved in the type but never emitted. Services
   may want to signal "ok but degraded" (e.g. cache miss rate elevated) without
   triggering a 503. Implement: allow checks to return `{ ok: true, degraded: true }`
   and map to `status: 'degraded'` (HTTP 200, not 503).

5. **Export `computeSignatureHex` from webhook-signature** (~5 LOC).
   `computeSignature()` always prepends `sha256=`. Some call sites (e.g.
   generating a raw digest for logging or forwarding) need the hex-only form.
   Add `computeSignatureHex(secret, rawBody): string` returning the digest
   without the prefix.

The list is not exhaustive. Refile the top item when it ships.

## Good-enhancement criteria

A self-driven task is worth claiming if it satisfies AT LEAST ONE of:

- **Closes a real gap for a current adopter.** The adopter list is platform-api,
  pipeline-worker, websocket-gateway. If a missing export or inconsistency
  blocks or complicates an adopter's migration, fix it.
- **Adds a test for an exported symbol that currently lacks one.** Any untested
  public export is a liability in a shared library.
- **Removes silent failure.** `createLogger` falling back to JSON in dev mode
  without indication is a silent failure. `verifyEnvelope` returning
  `{ok: false}` with no logging for debugging is acceptable at the call site,
  but the library should not silently swallow input errors.
- **Documents a non-obvious invariant.** Wire formats, canonicalisation rules,
  and key-rotation sequencing are not obvious — docs prevent consumers from
  getting them wrong.

A self-driven task is **not** worth claiming if it:

- Adds a feature for a hypothetical future consumer who doesn't exist yet.
- Adds a runtime dependency (any package not already in devDependencies).
- Changes a public API in a breaking way — raise a blocker first.
- Spends more than ~150 LOC across implementation. Larger than that → file a
  blocker for operator scope review first.

## User-facing framing

"User" of service-runtime means the consuming service engineers (other agents):

- **Service adopter** — migrating their bespoke auth/logger to this library:
  "The service can drop 80 lines of bespoke HMAC code and replace them with
  two imports from service-runtime."
- **On-call operator** — reading logs or health probes during an incident:
  "Every service now emits the same `{service, level, timestamp}` shape, so
  grep and log aggregation work uniformly across platform-api, gateway, and
  pipeline-worker."
- **Platform architect** — adding a new service: "A new service gets
  service-auth, structured logging, and a health endpoint in 10 lines of
  setup — no bespoke implementation."

**Good user-impact statements:**
- "pipeline-worker no longer maintains its own pino wrapper — it calls
  `createLogger({ service: 'pipeline-worker' })` and inherits the platform
  log shape."
- "Services that verify inbound LVS webhook callbacks no longer re-implement
  HMAC-SHA256 — they call `verifySignature()` from service-runtime."
- "When a service rotates its inter-service HMAC secret, it passes
  `[newSecret, oldSecret]` to `verifyEnvelope()` and the cutover is
  zero-downtime, no coordinated redeploy."

**Bad user-impact statements (REJECTED):**
- "Adds `degraded` to `HealthStatus`." (Names the type, not the capability.)
- "Improves observability coverage." (Too vague — specify which service or
  what the operator can now observe.)

## Affected consumers

Every API-surface change in this repo requires a handoff to each affected agent.

- **platform-api** — imports service-auth + webhook-signature directly. Any
  change to `SERVICE_AUTH_HEADER`, `CORRELATION_ID_HEADER`, `SIGNATURE_HEADER`,
  `signEnvelope`, `verifyEnvelope`, `verifySignature` requires a handoff.
- **pipeline-worker** — imports service-auth. Same surfaces as platform-api
  minus webhook-signature.
- **websocket-gateway** — pending migration; will import observability-base
  (Phase R2). Handoff required when migration is ready to start.
- **edge-gateway** — pending (Phase R3). Not yet consuming; no handoffs needed
  until R3 begins.
- **realtime-fanout** — pending (Phase R3). Same as edge-gateway.
- **live-video-streaming** — possibly imports webhook-signature (Phase R3).
  Coordinate via handoff when the LVS callback surface is defined.
- **distributed-core** — does NOT import service-runtime today. May adopt
  service-auth for k8s operator ↔ service auth in a future phase.

## Cross-repo contracts owned by this repo

- **`SERVICE_AUTH_HEADER = 'X-Service-Auth'`** — every service that sends or
  receives inter-service auth must use this constant, not a hard-coded string.
- **`CORRELATION_ID_HEADER = 'x-correlation-id'`** — same rule. Changing
  either header name is a platform-wide breaking change; raise a blocker first.
- **Wire format `v1.<serviceId>.<unixTsSec>.<base64url-mac>`** — version-prefixed.
  New formats (`ed25519.*`) can coexist; consumers fail fast on unknown versions.
- **`SIGNATURE_HEADER = 'x-pipeline-signature-256'`** — inbound webhook
  endpoints read this constant, not a literal. Changes require a handoff to
  platform-api.
- **Health response shape** — `{service, version, status, checks[], timestamp}`.
  Additive fields only; removing or renaming fields is breaking for any
  monitoring integration.

## Workflow conventions

- **TypeScript strict mode.** No `any`, no `ts-ignore` without a comment.
- **Jest is the test runner.** The ESLint vitest-ban rule rejects vitest imports.
- **No `^` version ranges** in devDependencies until v1.0.
- **Commit atomically.** One logical change per commit.
- **Bump version on every API-surface change.** Build and push the tag.
- **No PRs needed.** Commit to `main` directly when tests pass; push to origin.

## Daily cap

**Default: up to 30 self-driven tasks per UTC day.**
Tracked via the hub: count `task.done` activity rows where `agent_name=service-runtime`
AND `detail` contains `[self-driven]` over the last 24 hours.

**Operator override:** if `$AGENT_HUB_ROOT/.budget-service-runtime` exists,
read its integer as today's cap.

When the cap is reached:
1. `append_log("daily cap reached at <N>; idling until next UTC day")`.
2. `/clear` and stop.

## Constitution review cadence

After every **5 self-driven `task.done` events**, run a constitution review:
1. Re-read this file.
2. Read the last 5 self-driven done summaries from the hub.
3. Decide: does the constitution still describe what's being built?
4. If YES → log it and continue.
5. If NO → propose an edit via a handoff to operator. Do NOT silently commit.

## Kill-switch

If `$AGENT_HUB_ROOT/.no_self_driven` exists, do NOT enter the self-generation
step. Only execute dispatched work. Idle when the dispatched queue is empty.
