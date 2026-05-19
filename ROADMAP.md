# ROADMAP — @connorhoehn/service-runtime

> Last updated: 2026-05-17
> Current version: 0.1.23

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
- [x] Input validation hardening — `serviceId` dot guard in `signEnvelope`,
      non-plain-object guard in `stableStringify` (v0.1.7–0.1.8)
- [x] Per-check `timeoutMs` override in `HealthCheck` interface — closes
      docs/impl mismatch; individual checks can now override the global timeout (hub#339, v0.1.9)
- [x] Test hardening wave 3 — `verifyEnvelope` with non-string headers (undefined, null,
      string[]) pinned to `malformed`; default ttlSec=300 and toleranceSec=30 pinned
      (113 tests, hub#428, hub#442, v0.1.10–0.1.13)
- [x] Docs: correct `ttlSec` quick-reference comment (informational on signer, enforced on
      verifier); fix inbound `req.headers` read to use `.toLowerCase()` (hub#436, hub#440,
      v0.1.11–0.1.12)
- [x] Input validation hardening wave 2 — `createLogger` and `makeHealthHandler` throw
      immediately on empty/whitespace-only service name instead of silently producing
      `"service":""` in every log line / health response (hub#470, hub#479, v0.1.15–0.1.16)
- [x] Input validation hardening wave 3 — `signEnvelope` throws on whitespace-only
      `serviceId`, consistent with guards in `createLogger` and `makeHealthHandler`;
      prevents silent malformed-wire-token from unset env var (hub#497, v0.1.17)
- [x] Input validation hardening wave 4 — `makeHealthHandler` throws on empty or
      whitespace-only `version`; prevents `"version":""` in health responses when
      `npm_package_version` env var is set but empty (hub#522, v0.1.18)
- [x] Input validation hardening wave 5 — `verifyEnvelope` throws when
      `opts.allowedServices` is missing, empty, not an array, or contains a
      non-string/whitespace entry; replaces a low-level `TypeError` (undefined
      case) and a silent stream of `unknown-service` (empty-array case) with a
      single clear thrown Error at the call site (hub#790, v0.1.19)
- [x] Input validation hardening wave 6 — `computeSignatureHex` and
      `verifySignature` (webhook-signature) throw on empty/whitespace `secret`;
      consistent with `signEnvelope` whitespace guard. Prevents the silent
      failure where `WEBHOOK_SECRET=""` lets an attacker forge a valid HMAC
      against the deterministic empty-key digest (hub#818, v0.1.20)
- [x] Input validation hardening wave 7 — `makeHealthHandler` validates the
      `checks` array shape: rejects non-arrays, non-object entries, entries
      with empty/whitespace `name`, and entries with a non-function `check`.
      Surfaces handler-wiring bugs at boot instead of `/health` returning 500
      under load (v0.1.21)
- [x] Input validation hardening wave 8 — `verifyEnvelope` throws when
      `opts.ttlSec` or `opts.toleranceSec` is explicitly passed but is
      `NaN`, `±Infinity`, negative, or a non-number. Without the guard,
      `parseInt(process.env.VERIFY_TTL_SEC ?? '300')` on a malformed env var
      yields `NaN`, the staleness comparison `tsSec < nowSec - NaN` is always
      false, and replay protection is silently disabled (hub#855, v0.1.22)
- [x] Input validation hardening wave 9 — `makeHealthHandler` throws when
      `opts.timeoutMs` or any per-check `HealthCheck.timeoutMs` is explicitly
      passed but is `NaN`, `±Infinity`, negative, or a non-number. Without the
      guard, `setTimeout(fn, NaN)` coerces to ~1ms and every check returns
      `error: "timed out after NaNms"` (i.e. /health silently 503s under any
      bad env-var-derived timeout) (hub#857, v0.1.23)
- [x] Input validation hardening — `signEnvelope` throws when `opts.ttlSec`
      is explicitly passed but is `NaN`, `±Infinity`, negative, or a
      non-number. Closes the signer/verifier consistency gap: `verifyEnvelope`
      already rejected the same values in wave 8, but `signEnvelope` silently
      accepted them (hub#901, v0.1.27)
- [x] Lift `requireServiceAuthRawHttp` middleware from websocket-gateway.
      Raw-http (non-Express) service-auth gate that pairs with the express
      variant in `pipeline-runtime`. Posture matrix preserved from gateway
      verbatim (dev pass-through / prod 503 / 401 on bad envelope / handler
      invoked with `req.serviceContext` on success). Consolidates the
      cross-service duplication flagged in the DC v0.24 round-2 audit.
      Adds 15 tests + index re-export + `CHANGELOG.md` (v0.1.28)
- [ ] Migrate `platform-api` off bespoke logger to `createLogger` (pending)
- [ ] Migrate `pipeline-worker` off bespoke logger to `createLogger` (pending)

---

## Phase R2 — websocket-gateway migration

Goal: gateway fully adopts all relevant modules. Observability-base is already
live (createLogger + makeHealthHandler adopted in src/server.ts and
src/utils/structured-logger.ts as of v0.1.1 pin). Remaining items:

- [x] `observability-base` (`createLogger` + `makeHealthHandler`) — adopted ✅
- [x] Bump pin from v0.1.1 to v0.1.6 (hub task done; consumers on v0.1.18 as of 2026-05-16)
- [ ] `service-auth` — evaluate whether gateway-to-service calls need HMAC auth
- [x] Add `observability-base` integration test against real Express (hub#179, commit 441b3e7)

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
- [ ] **Tracing (R4, hub#183):** When the platform picks an OTEL backend, add a
      `traceId` field to `createLogger` context so every log line carries the
      trace ID automatically. Design note: `createLogger` already accepts
      `context?: Record<string, unknown>` — callers would pass `{ traceId }`
      there today. A future `createLoggerWithTrace(opts, getTraceId: () => string)`
      overload could inject it automatically per-log. Defer until pipeline-worker
      adopts OTEL (they'll define the `traceId` shape first).
- [ ] Metrics: `prom-client` label-cardinality convention (defer until at
      least two services instrument the same counter)

---

## Phase R5 — v1.0 stable API freeze

Goal: the public API is stable enough to remove the "no `^` ranges" policy
and let consumers use minor-version ranges.

- [x] Remove all remaining spike-era comments from source files (hub#241, commit 296ec98, v0.1.7)
- [ ] Formal semver guarantee: majors only for breaking changes
- [ ] **Ed25519 wire format (hub#184):** Add `ed25519.<svcId>.<keyId>.<ts>.<sig>`
      as a second wire format alongside the existing `v1.*` HMAC format.
      Design note (already in `src/service-auth.ts` comments): signers hold a
      private Ed25519 key; verifiers fetch the matching public key from
      event-catalog keyed by `(serviceId, keyId)`. The `verifyEnvelope` prefix
      dispatch (`version === 'v1'` vs `version === 'ed25519'`) is already
      designed — just not implemented. No API break: new format coexists with
      `v1.*`; verifiers that don't support `ed25519` return `'malformed'`
      (graceful degradation). Target: post-v1, coordinate with event-catalog
      agent on the public-key registry API.
- [ ] **distributed-core service-auth (hub#185, deferred post-v1):** Operator
      decision 2026-05-16 — Option B chosen. The k8s operator does not adopt
      service-auth pre-v1. Rationale: operator is still bootstrapping (no real
      controller-to-service HTTP calls yet); auth patterns should be defined
      once the operator's API surface is stable. Revisit when dc-k8s-operator
      reaches v1 and needs to call service HTTP endpoints directly.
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
