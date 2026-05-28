# CLAUDE.md — @connorhoehn/service-runtime

Cross-cutting service runtime primitives shared across the platform.
A small, stable library. Be conservative with changes — every export
is consumed by at least one other agent's repo.

## Commands

```sh
npm test              # Jest — test files under test/
npm run build         # tsc → dist/
npm run typecheck     # tsc --noEmit (no emit, fast)
npm run lint          # eslint src/ test/
npm run lint:fix      # eslint --fix
```

All changes must pass `npm test` before committing. The ESLint config
includes a vitest-ban rule — **use Jest, not vitest**.

## Module map

| Source file | Exports |
|---|---|
| `src/service-auth.ts` | `SERVICE_AUTH_HEADER`, `CORRELATION_ID_HEADER`, `SignOptions`, `VerifyOptions`, `VerifyResult`, `signEnvelope()`, `verifyEnvelope()` |
| `src/observability-base.ts` | `createLogger()`, `makeHealthHandler()`, and all supporting types |
| `src/webhook-signature.ts` | `SIGNATURE_HEADER`, `generateWebhookSecret()`, `computeSignatureHex()`, `computeSignature()`, `verifySignature()` |
| `src/auth/require-service-auth-raw-http.ts` | `requireServiceAuthRawHttp()`, `ServiceContext`, `RequireServiceAuthRawHttpOptions` — raw-http (non-Express) HMAC service-auth gate; pairs with the Express variant in `pipeline-runtime` |
| `src/auth/verify-jwt.ts` | `createJwtVerifier()`, `requireJwt()`, `JwtVerifyError`, `JwtPayload`, `JwtVerifyErrorReason`, `JwtVerifierOptions`, `JwtVerifier` — JWT verification via JWKS or static secret + raw-http middleware |
| `src/auth/express-jwt.ts` | `requireJwtExpress()`, `RequireJwtExpressOptions` — Express middleware variant of `requireJwt()` |
| `src/http/cors.ts` | `createCorsMiddleware()`, `CorsOptions` — raw-http CORS middleware |
| `src/http/express-cors.ts` | `createCorsMiddlewareExpress()` — Express variant; shares `CorsOptions` |
| `src/http-raw/write-json.ts` | `writeJson()`, `writeError()`, `WriteJsonOptions`, `WriteErrorOptions` — raw `http.ServerResponse` JSON writers |
| `src/http-raw/read-json-body.ts` | `readJsonBody()`, `ReadJsonBodyOptions` — bounded JSON body reader (size + timeout caps) |
| `src/http-raw/errors.ts` | `JsonBodyTooLargeError`, `JsonBodyParseError`, `JsonBodyTimeoutError` |
| `src/lifecycle/graceful-shutdown.ts` | `createShutdownManager()`, `drainHttpServer()`, `ShutdownHook`, `ShutdownManagerOptions`, `ShutdownManager` — SIGTERM/SIGINT trapping + ordered hook execution |
| `src/observability/span.ts` | `withSpan()`, `createTracer()`, plus `context` and `trace` re-exports from `distributed-core` (OTel) |
| `src/config/load-config.ts` | `loadConfig()`, `ConfigValidationError`, `ConfigField`, `ConfigFieldType`, `ConfigSchema`, `ConfigResult` — env-var config loader with typed schema |
| `src/context/request-context.ts` | `getCurrentRequestContext()`, `runWithRequestContext()`, `getCorrelationId()`, `getUserId()`, `requestContextMiddleware()`, `withRequestContextRawHttp()`, plus options/context types — AsyncLocalStorage-based per-request context (correlation-id + user-id) |
| `src/index.ts` | Re-exports every module above |

## Coding conventions

- **TypeScript strict mode.** No `any`, no `ts-ignore` without a comment.
- **No runtime dependencies** beyond `pino` (peer). Keep it that way — every
  adopter pulls in what they pin.
- **Jest** is the test runner. One `*.test.ts` per module under `test/`.
- **ESLint v9** (`eslint.config.mjs`). The vitest-ban rule rejects vitest imports.
- **No comments unless the WHY is non-obvious.** Identifiers should be self-explaining.
- **No `^` ranges** in dependencies. Consumers pin specifically because this is
  pre-1.0.

## Versioning

Pre-1.0. Bump `package.json` version on every API-surface change:
- Patch: bug fix, internal refactor, test addition.
- Minor: new export (additive).
- Major: breaking change (avoid; raise a blocker first).

After bumping, build (`npm run build`) and push so consumers can pin the new tag.

## Env-var conventions

All consuming services should read secrets from the following env vars.
The names are not enforced by this library (callers supply values to the
functions), but the convention keeps rotation scripts, runbooks, and
Kubernetes secret mounts uniform across the platform.

| Env var | Used by | Purpose |
|---|---|---|
| `SERVICE_AUTH_SECRET` | All services calling `signEnvelope` / `verifyEnvelope` | Shared HMAC-SHA256 key for inter-service auth. Rotate by passing `[newSecret, oldSecret]` to `verifyEnvelope` during cutover. |
| `SERVICE_ID` | All services calling `signEnvelope` | Identifies the signing service in the auth envelope (e.g. `platform-api`, `pipeline-worker`). |
| `WEBHOOK_SECRET` | Services calling `verifySignature` | 64-hex-char secret for inbound webhook verification. Mint with `generateWebhookSecret()`. |
| `LOG_LEVEL` | All services calling `createLogger` | Pino log level (`trace`, `debug`, `info`, `warn`, `error`). Defaults to `info` if unset. |

**Key rotation sequence for `SERVICE_AUTH_SECRET`:**

1. Generate new secret (e.g. `openssl rand -hex 32`).
2. Update verifiers first: set `secret: [newSecret, oldSecret]` in `verifyEnvelope` calls and deploy.
3. Update signers: set `SERVICE_AUTH_SECRET=<newSecret>` and deploy staggered.
4. Once all signers are on the new secret, drop `oldSecret` from the verifier array.

## Quick reference

Minimal call patterns for each module — copy and adapt for adoption.

**service-auth** (inter-service HMAC auth):
```ts
import { signEnvelope, verifyEnvelope, SERVICE_AUTH_HEADER } from '@connorhoehn/service-runtime';

// Outbound: sign before sending
const token = signEnvelope(payload, {
  secret: process.env.SERVICE_AUTH_SECRET!,   // must be non-empty; no whitespace-only strings
  serviceId: process.env.SERVICE_ID!,         // e.g. 'platform-api' — no dots; no whitespace-only
  ttlSec: 30,                            // informational only — signer does not enforce; verifier enforces (default 300s)
});
req.headers[SERVICE_AUTH_HEADER] = token;

// Inbound: verify before processing — first arg is the header value; payload goes in opts
// Node.js/Express lowercases all incoming header names, so use .toLowerCase() when reading.
const result = verifyEnvelope(req.headers[SERVICE_AUTH_HEADER.toLowerCase()], {
  secret: process.env.SERVICE_AUTH_SECRET!,   // or [newSecret, oldSecret] during rotation
  payload,                                     // same payload object/string that was signed
  allowedServices: ['platform-api'],           // required; restrict inbound calls to named services
});
if (!result.ok) return res.status(401).json({ error: result.reason });
```

**observability-base** (structured logging + health endpoint):
```ts
import { createLogger, makeHealthHandler } from '@connorhoehn/service-runtime';

const log = createLogger({
  service: 'my-service',
  context: { region: 'us-east-1' },   // optional — bound to every log line
});
log.info({ userId }, 'user action');

// Express health endpoint
app.get('/health', makeHealthHandler({
  service: 'my-service',
  version: process.env.npm_package_version ?? '0.0.0',
  checks: [
    { name: 'db', check: () => db.ping() },         // ok: true/false
    { name: 'cache', check: () => cache.ping(), timeoutMs: 200 },
  ],
  timeoutMs: 5000,   // global default per check; per-check value overrides
}));
```

**webhook-signature** (inbound webhook verification):
```ts
import { verifySignature, generateWebhookSecret, computeSignature, computeSignatureHex, SIGNATURE_HEADER } from '@connorhoehn/service-runtime';

// Verify (middleware — rawBody must be the raw Buffer, not parsed JSON)
const ok = verifySignature(process.env.WEBHOOK_SECRET!, rawBody, req.headers[SIGNATURE_HEADER]);
if (!ok) return res.status(401).end();

// Generate a new secret (run once; store as WEBHOOK_SECRET)
const secret = generateWebhookSecret();   // 64-char lowercase hex

// Compute a signature for integration tests or webhook forwarding:
const sig = computeSignature(secret, rawBody);      // 'sha256=<hex>' — use for header comparison
const hex = computeSignatureHex(secret, rawBody);   // raw hex only — use for logging or custom formats
```

## Key design decisions

- **`signEnvelope`/`verifyEnvelope`** use HMAC-SHA256 over JWT intentionally —
  smaller wire format (~80 bytes vs ~200), no `alg:none` footgun, direct
  control over TTL and clock-skew knobs. Wire format:
  `v1.<serviceId>.<unixTsSec>.<base64url(HMAC-SHA256(secret, "<serviceId>.<unixTsSec>.<payloadString>"))>`
  where `payloadString` is sorted-key JSON for objects or the raw string for
  string payloads. The timestamp appears inside the MAC input so replay
  attacks can't combine a valid MAC with a fake timestamp.
- **Payload canonicalisation** (sorted-key JSON) means two structurally-equal
  bodies sign identically; key-order differences don't break verification.
- **`secret: string | string[]`** on the verifier enables zero-downtime key
  rotation: deploy new secret, update verifiers to accept both, stagger
  signers, drop old secret.
- **`makeHealthHandler`** runs all checks in parallel with per-check timeouts
  so one slow dependency can't hang the entire probe.
- **`pino-pretty`** is a devDependency and is try-required in
  `NODE_ENV=development`. Production stays pure JSON. Removing pino-pretty
  from devDependencies silently breaks dev-mode logging — don't.
