# ROADMAP — @connorhoehn/service-runtime

> Last updated: 2026-05-15
> Current version: 0.1.1

This library provides cross-cutting runtime primitives (service auth,
observability, webhook verification) shared across the platform. The
roadmap tracks adoption by consuming services; the library itself changes
only when a gap is found or a consumer needs a new surface.

---

## Phase R0 — Extraction (done, v0.1.0–0.1.1)

Migrated three Block 0 spike libs out of `platform-api/src/lib/` into
this shared package so every future split service can consume them without
forking.

- [x] `service-auth` — HMAC-SHA256 envelope, key-rotation support
- [x] `observability-base` — `createLogger` + `makeHealthHandler`
- [x] `webhook-signature` — GitHub-style `X-...-Signature-256` helpers
- [x] Export `SERVICE_AUTH_HEADER` + `CORRELATION_ID_HEADER` constants (v0.1.1)
- [x] ESLint v9 + vitest-ban rule (wave11-e)
- [x] TypeScript ~5.6.3 (wave11-b)

---

## Phase R1 — Adoption bootstrapping (current)

Goal: existing platform-api and pipeline-worker callers are migrated off
hand-rolled copies; agent context established.

- [x] Bootstrap agent context — CLAUDE.md, ROADMAP.md, CONSTITUTION.md (this task)
- [ ] Migrate `platform-api` off bespoke logger to `createLogger` (pending)
- [ ] Migrate `pipeline-worker` off bespoke logger to `createLogger` (pending)
- [ ] Add `pino-pretty` to devDependencies so `createLogger` dev-mode path
      is testable locally without silent fallback

---

## Phase R2 — websocket-gateway migration

Goal: gateway drops its bespoke `structured-logger.js` and uses the shared
`createLogger` factory. Largest single-consumer migration (3–5 call sites).

- [ ] Audit `websocket-gateway/src/utils/structured-logger.js` call sites
- [ ] Migration handoff to websocket-gateway agent
- [ ] Add `observability-base` integration test against Express-duck-type

---

## Phase R3 — M3 gateway-split adoption

Goal: edge-gateway and realtime-fanout (both new services from the M3 split)
adopt all three modules at boot rather than hand-rolling each.

- [ ] edge-gateway: service-auth, observability-base, webhook-signature
- [ ] realtime-fanout: service-auth, observability-base
- [ ] live-video-streaming: webhook-signature for LVS callbacks (coordinate
      via handoff)

---

## Phase R4 — Conventions hardening

Goal: fill the known gaps before this library is stable enough to freeze.

- [ ] `makeHealthHandler`: expose `degraded` status for ok-with-warning
      (currently emitted never; consumer demand gates this)
- [ ] Tracing: document OTEL decision; add a `traceId` field convention to
      `createLogger` context if the platform adopts a collector
- [ ] Metrics: `prom-client` label-cardinality convention (defer until at
      least two services instrument the same counter)
- [ ] Secret management: document env-var naming convention for HMAC keys
      (`SERVICE_RUNTIME_AUTH_SECRET`, etc.) across all callers

---

## Phase R5 — v1.0 stable API freeze

Goal: the public API is stable enough to remove the "no `^` ranges" policy
and let consumers use minor-version ranges.

- [ ] Remove all remaining spike-era comments from source files
- [ ] Formal semver guarantee: majors only for breaking changes
- [ ] OpenAPI-like machine-readable export manifest (if needed by
      distributed-core k8s operator for service graph injection)
- [ ] Tag `v1.0.0` and push

---

## Non-goals (will not do)

- **HTTP server.** This is a library; it never becomes a running service.
- **Runtime schema validation.** That belongs to event-catalog.
- **OTEL collector integration.** Out of scope until the platform commits
  to a tracing backend.
- **Multi-language clients.** TypeScript only; cross-language FFI via HTTP
  or gRPC is the consuming service's concern.
