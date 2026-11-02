# @connorhoehn/service-runtime

Shared service runtime primitives for the platform — service auth,
structured logging, HTTP plumbing, lifecycle, and config in one versioned
dependency.

This is a library, never a running service. It exists so that a new
backend service can boot without re-deriving the same cross-cutting
primitives in yet another repo.

## Install

Not published to npm. Consumers install from a GitHub ref, pinned exactly
(no `^` ranges — the surface is pre-1.0):

```jsonc
"dependencies": {
  "@connorhoehn/service-runtime": "github:connorhoehn/service-runtime#v0.3.1"
}
```

`dist/` is committed to the repo and `prepare` skips the build when it is
present, so installs need no build step.

## Entry points

Three of them. Pick the one matching the surface you need — the smaller
barrels keep Express types and runtime out of services that don't use it.

| Import path | What's behind it |
|---|---|
| `@connorhoehn/service-runtime` | Transport-neutral: service-auth, logging + health, webhook signatures, lifecycle, spans, config, request-context accessors, JWT verifier core |
| `@connorhoehn/service-runtime/express` | `requestContextMiddleware`, `requireJwtExpress`, `createCorsMiddlewareExpress` |
| `@connorhoehn/service-runtime/raw-http` | `requireJwt`, `requireServiceAuthRawHttp`, `withRequestContextRawHttp`, `createCorsMiddleware`, `writeJson`, `writeError`, `readJsonBody`, `JsonBody*Error` |

Heuristic: takes an Express `Request`/`Response` or mounts via
`app.use(...)` → `./express`. Takes a raw `IncomingMessage`/
`ServerResponse` or wraps an `http.createServer` listener → `./raw-http`.
Everything else → root.

> **Deprecation, v0.3.x and v0.4.x.** The root barrel still re-exports every
> Express and raw-http symbol, marked `@deprecated`. **Those re-exports
> remain available in v0.4.0** — move to the subpath import for new code.

## What's in the box

**Auth**

- **`service-auth`** — HMAC-SHA256 envelope for service-to-service auth.
  Wire format `v1.<serviceId>.<unixSec>.<base64url-hmac>`. The timestamp
  is inside the MAC input, so a replay can't pair a valid signature with a
  forged timestamp. `secret: string | string[]` on the verifier is what
  makes zero-downtime key rotation possible.
- **`verify-jwt`** — `createJwtVerifier` (JWKS or static secret, cached
  fetches), `requireJwt` for raw-http, `requireJwtExpress` for Express.
  Failures carry a typed `reason`: `missing`, `expired`, `bad-signature`,
  `wrong-audience`.
- **`require-service-auth-raw-http`** — the service-auth gate as a
  raw-http handler wrapper, with the dev-pass-through / prod-503 /
  401-on-bad-envelope posture matrix.
- **`webhook-signature`** — GitHub-style `X-...-Signature-256` HMAC
  helpers for inbound webhooks: `computeSignature`,
  `computeSignatureHex`, `verifySignature`, `generateWebhookSecret`.

**Observability**

- **`observability-base`** — `createLogger` (pino, consistent JSON shape,
  optional `autoEnrichFromContext` to stamp correlation and user IDs on
  every line) and `makeHealthHandler`, which runs dependency checks in
  parallel with per-check timeouts so one slow dependency can't hang the
  probe.
- **`observability/span`** — `withSpan` and `createTracer` for
  OpenTelemetry, re-exported from distributed-core so there's a single
  canonical implementation.
- **`context/request-context`** — AsyncLocalStorage per-request context.
  A correlation ID reaches deep call sites without being threaded through
  every signature. Express middleware and a raw-http wrapper included.

**HTTP**

- **`http/cors`** — CORS with origin reflection and OPTIONS preflight
  short-circuit, in raw-http and Express flavors.
- **`http-raw`** — `writeJson` / `writeError` (idempotent on
  `res.writableEnded`) and `readJsonBody`, a bounded reader with size and
  timeout caps that throws typed errors rather than a bare `SyntaxError`.

**Runtime**

- **`lifecycle/graceful-shutdown`** — `createShutdownManager` traps
  SIGTERM/SIGINT and runs hooks LIFO with a per-hook timeout and an
  overall budget before force-exit; `drainHttpServer` stops accepting and
  waits out in-flight requests, so rolling deploys don't sever them.
- **`config/load-config`** — typed env-var loader that collects **every**
  validation failure before throwing, so one boot surfaces the full list
  of misconfigured vars instead of the first.

Call patterns for each module live in `CLAUDE.md` under "Quick
reference".

## Adopters

| Service | Pinned at | Uses |
|---|---|---|
| websocket-gateway | v0.2.4 | createLogger, makeHealthHandler, signEnvelope, requireServiceAuthRawHttp, writeJson, withSpan, shutdown |
| platform-api | v0.2.4 | createLogger, makeHealthHandler, withSpan, shutdown, requestContextMiddleware, getCorrelationId |
| vnl-ads | v0.2.4 | verifySignature (inbound webhooks) |
| message-queue | 0.3.1 (SHA) | createLogger, loadConfig |
| realtime-modules | optional peer | none at runtime — inlines a wire-compatible v1 envelope signer |

## Local dev

```sh
npm install
npm test          # Jest — test files under test/
npm run typecheck # tsc --noEmit
npm run lint      # eslint (includes a vitest-ban rule — use Jest)
npm run build     # tsc → dist/
```

`dist/` is committed. Any change to `src/` must rebuild and commit
`dist/` in the same commit, or consumers silently resolve the previous
build — that shipped broken in v0.2.1–v0.2.3.

## Versioning

Pre-1.0; the surface evolves as consumers pull on it. Bump the version on
every API-surface change, then **tag the release and push the tag** —
consumers install by GitHub ref, so an untagged version is unreleased.
See `CHANGELOG.md` for release history and `ROADMAP.md` for what's next.

## HTTP operation signatures (0.4.0)

`signServiceRequest` and `verifyServiceRequest` reuse the existing HMAC envelope
while binding an audience, uppercase method, exact origin-form path/query and
UTF-8 body. `createServiceRequestHeaders` supplies the per-request signing hook
for HTTP clients. Keep raw body bytes until verification; parsing and
reserializing JSON changes the signed body. Redirects must not be followed by
a signed client. Use TLS/private transport and a receiver-specific secret.

The verifier defaults to a 60-second signature lifetime and 10-second future
skew allowance. This is not nonce-based replay prevention: repeated identical
requests inside that window can verify. Mutation handlers need idempotency.
Every holder of a shared secret can assert any allowed service ID; use separate
trust boundaries rather than treating IDs sharing one secret as isolated users.
Legacy body-only envelope helpers and root-barrel aliases remain compatible;
the previously planned alias removal is deferred so adopters need no unrelated
import migration for this additive release.

### Static capability validation

`@connorhoehn/service-runtime/capabilities` exports `evaluateCapabilities`,
`assertCapabilities` and `RuntimeCapabilityError`. Supply providers
(`{ id, capabilities }`) and feature requirements (`{ feature, provider, capabilities }`)
before opening resources. Identifiers use letters, digits, `.`, `:`, `_`, `-`,
start with a letter and have at most 96 characters. Capabilities are extensible
identifiers, not configuration values. Duplicate provider IDs are errors.

Hosts choose requirements for their enabled features and runtime profile. For
example, durable jobs require `persistent` and `conditional-write`; replicas may
also require `shared`. Ephemeral presence can still use an in-memory adapter.
These declarations describe guarantees verified by adapter contract tests; they
do not probe dependency availability or replace authorization. Use existing
health probes/readiness gates for live failures.

`@connorhoehn/service-runtime/signing` exports the existing envelope and HTTP
request signing helpers through a small Node crypto-only boundary. It shares
implementation and identity with the root entrypoint. Neither new subpath starts
services, installs signal handlers or opens connections.

### Local work attempt ownership (0.6.0)

`@connorhoehn/service-runtime/work` exports `maintainAttempt`. A host supplies
its conditional renewal callback and a conservative local lease window. Renewals
serialize; the deadline is measured from send time using a monotonic clock. A
rejected, late or hanging renewal aborts the guard even while IO is pending.
`run` observes late promise failures, `assertLive` fences local result handling,
and `stop` clears timers/listeners. The host must still check its store's attempt
token at every authoritative write and stop owned subprocesses on abort. This is
a lifecycle primitive, not a queue, database, process supervisor or dispatcher.
No timer or transport starts merely by importing the subpath.
