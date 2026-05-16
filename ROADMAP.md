# ROADMAP — @connorhoehn/service-runtime

> Last updated: 2026-05-16
> Current version: 0.1.6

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
- [x] Add `pino-pretty` to devDependencies so `createLogger` dev-mode path
      works locally without silent JSON fallback (v0.1.1)
- [x] Document env-var naming conventions in CLAUDE.md (v0.1.2)
- [x] Export `computeSignatureHex` — raw hex digest without `sha256=` prefix (v0.1.3)
- [x] Test hardening — constants pinned, boundary conditions, MAC wire-format
      known-vector, rotation edge cases (v0.1.3–0.1.5)
- [x] Test hardening wave 2 — base64urlDecode codec, LOG_LEVEL env var, parallel
      health checks, empty-body webhook, jest worker OOM cap (v0.1.6)
- [ ] Migrate `platform-api` off bespoke logger to `createLogger` (pending)
- [ ] Migrate `pipeline-worker` off bespoke logger to `createLogger` (pending)

---

## Phase R2 — websocket-gateway migration

Goal: gateway fully adopts all relevant modules. Observability-base is already
live (createLogger + makeHealthHandler adopted in src/server.ts and
src/utils/structured-logger.ts as of v0.1.1 pin). Remaining items:

- [x] `observability-base` (`createLogger` + `makeHealthHandler`) — adopted ✅
- [ ] Bump pin from v0.1.1 to v0.1.6 (handoff #49 sent)
- [ ] `service-auth` — evaluate whether gateway-to-service calls need HMAC auth
- [ ] Add `observability-base` integration test against real Express (hub#179)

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

- [x] `makeHealthHandler`: `degraded` status — HTTP 200 with `status: 'degraded'`
      when all checks pass but at least one signals elevated concern (v0.1.2)
- [x] Secret management: env-var naming convention documented in CLAUDE.md
      (`SERVICE_AUTH_SECRET`, `SERVICE_ID`, `WEBHOOK_SECRET`, `LOG_LEVEL`) (v0.1.2)
- [ ] Tracing: document OTEL decision; add a `traceId` field convention to
      `createLogger` context if the platform adopts a collector
- [ ] Metrics: `prom-client` label-cardinality convention (defer until at
      least two services instrument the same counter)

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
