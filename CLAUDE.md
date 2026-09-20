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

## Entry points

Three published entry points (as of v0.3.0). Pick the one that matches
the surface you actually need; smaller barrels keep Express types and
runtime deps out of services that don't need them.

| Import path | Symbols behind it | Notes |
|---|---|---|
| `@connorhoehn/service-runtime` | Entry-point-neutral surface: `signEnvelope` / `verifyEnvelope` + headers, `createLogger`, `makeHealthHandler`, webhook-signature helpers, lifecycle (`createShutdownManager`, `drainHttpServer`), OTel span (`withSpan`, `createTracer`), `loadConfig`, the request-context **accessors** (`getCurrentRequestContext`, `getCorrelationId`, `getUserId`, `runWithRequestContext`), and the **JWT verifier core** (`createJwtVerifier`, `JwtVerifyError`). | The root barrel. Use for symbols that don't bind to a transport. |
| `@connorhoehn/service-runtime/express` | `requestContextMiddleware`, `requireJwtExpress`, `createCorsMiddlewareExpress`. | Express-coupled middleware factories. Importing this entry point is the signal to your bundler that Express types/runtime are on the dep graph. |
| `@connorhoehn/service-runtime/raw-http` | `requireJwt`, `requireServiceAuthRawHttp`, `withRequestContextRawHttp`, `createCorsMiddleware`, `writeJson`, `writeError`, `readJsonBody`, and the `JsonBody*Error` classes. | Helpers for services on Node's built-in `http.createServer` (no Express). |

**Backwards-compat shim, v0.3.x and v0.4.x.** The root barrel currently
re-exports every Express and raw-http symbol with a `@deprecated` JSDoc
marker. **These root re-exports remain available in v0.4.0** — migrate to
the matching subpath import for new code. The cross-barrel
test in `test/subpath-exports.test.ts` enforces that root and subpath
stay in lockstep for the v0.3.x and v0.4.x lines.

**Heuristic:** if your symbol takes an Express `Request`/`Response` or
mounts via `app.use(...)`, it lives behind `./express`. If it takes a
raw Node `IncomingMessage`/`ServerResponse` or wraps a `http.createServer`
listener, it lives behind `./raw-http`. Everything else stays on the
root.

## Coding conventions

- **TypeScript strict mode.** No `any`, no `ts-ignore` without a comment.
- **Runtime dependencies are capped at the three we already have** —
  `distributed-core` (OTel surface), `jsonwebtoken` and `jwks-rsa` (JWT
  verification, added in v0.2.0). `pino` stays a peer. Adding a fourth needs
  a real justification: every adopter inherits whatever we pin.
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
  autoEnrichFromContext: true,        // optional (v0.2.2) — stamps correlationId + userId
                                      // from the active request context onto every line.
                                      // Off by default; pairs with requestContextMiddleware.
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

**verify-jwt + express-jwt** (JWT bearer-token verification via JWKS):
```ts
import { createJwtVerifier, requireJwt, requireJwtExpress, JwtVerifyError } from '@connorhoehn/service-runtime';

// Build a verifier once at startup — JWKS fetches are cached internally (default 10min).
const verifyJwt = createJwtVerifier({
  issuer: process.env.JWT_ISSUER!,        // e.g. 'https://cognito-idp.us-east-1.amazonaws.com/<pool-id>'
  audience: process.env.JWT_AUDIENCE!,    // client ID; mismatches surface as reason='wrong-audience'
  jwksUri: process.env.JWKS_URI!,         // typically <issuer>/.well-known/jwks.json
});

// Raw-http: wrap the protected handler. Attaches req.jwtPayload; 401 on failure.
server.on('request', requireJwt(verifyJwt)(myHandler));

// Express: middleware variant. Attaches decoded payload to req.jwt (or req.user via setUserOn).
app.use('/api', requireJwtExpress(verifyJwt, { setUserOn: 'req.user' }));

// Direct verification (e.g. for WS upgrades or non-HTTP token sources):
try {
  const payload = await verifyJwt(token);
} catch (e) {
  if (e instanceof JwtVerifyError) { /* e.reason: 'missing' | 'expired' | 'bad-signature' | 'wrong-audience' */ }
}
```

**http/cors + http/express-cors** (CORS middleware):
```ts
import { createCorsMiddleware, createCorsMiddlewareExpress } from '@connorhoehn/service-runtime';

const opts = {
  origins: ['https://app.example.com'],   // ['*'] to allow all; per-request reflect-origin when listed
  credentials: true,                       // sets Access-Control-Allow-Credentials
  // methods / headers / maxAge have sensible defaults
};

// Raw-http: wraps a handler with CORS headers + OPTIONS preflight short-circuit.
server.on('request', createCorsMiddleware(opts)(myHandler));

// Express: same CorsOptions; mount before route handlers.
app.use(createCorsMiddlewareExpress(opts));
```

**http-raw** (bounded JSON I/O for raw `http.ServerResponse`):
```ts
import {
  writeJson, writeError, readJsonBody,
  JsonBodyTooLargeError, JsonBodyParseError, JsonBodyTimeoutError,
} from '@connorhoehn/service-runtime';

server.on('request', async (req, res) => {
  // Read JSON body with size + timeout caps (defaults: 1MB / 30s).
  let body: unknown;
  try {
    body = await readJsonBody(req, { maxBytes: 64 * 1024, timeoutMs: 5_000 });
  } catch (e) {
    if (e instanceof JsonBodyTooLargeError) return writeError(res, 413, 'body too large', { code: 'BODY_TOO_LARGE' });
    if (e instanceof JsonBodyParseError)   return writeError(res, 400, 'invalid JSON',   { code: 'BODY_PARSE' });
    if (e instanceof JsonBodyTimeoutError) return writeError(res, 408, 'request timeout', { code: 'BODY_TIMEOUT' });
    throw e;
  }
  // writeJson / writeError are idempotent — silent no-op if res.writableEnded.
  writeJson(res, 200, { ok: true, echoed: body });
});
```

**lifecycle/graceful-shutdown** (SIGTERM/SIGINT-bound ordered drain):
```ts
import { createShutdownManager, drainHttpServer } from '@connorhoehn/service-runtime';

const shutdown = createShutdownManager({
  hookTimeoutMs: 10_000,    // per-hook cap (default 10s)
  budgetMs: 30_000,         // overall cap before force-exit (default 30s)
});

// Hooks run in REVERSE registration order (LIFO) — last registered drains first.
shutdown.register('http',  () => drainHttpServer(server, 5_000));
shutdown.register('queue', () => queue.close());
shutdown.register('db',    () => db.end());

// SIGTERM/SIGINT bound automatically (bindSignals: true by default).
// Call shutdown.trigger('reason') to drain explicitly (tests, in-app failure escalation).
```

**observability/span** (OpenTelemetry spans, wraps `distributed-core`):
```ts
import { withSpan, createTracer } from '@connorhoehn/service-runtime';

// Common case: run a function inside a named span — status, error, end() handled for you.
const result = await withSpan(
  'my-service.handleRequest',
  { 'user.id': userId },
  async () => doWork(),
  { tracerName: 'my-service' },
);

// Advanced: get a Tracer for startActiveSpan / startSpan when withSpan isn't enough.
const tracer = createTracer('my-service');
```

**config/load-config** (typed env-var loader, collects ALL errors before throwing):
```ts
import { loadConfig, ConfigValidationError } from '@connorhoehn/service-runtime';

try {
  const cfg = await loadConfig({
    port:      { env: 'PORT',       type: 'number',  default: 3000 },
    serviceId: { env: 'SERVICE_ID', type: 'string',  required: true },
    debug:     { env: 'DEBUG',      type: 'boolean', default: false },
    features:  { env: 'FEATURES',   type: 'json',    default: {} },
    // requiredEnvVar gates prod-required behaviour: only required when
    // NODE_ENV=production OR the named gate var is 'true'.
    dbUrl:     { env: 'DB_URL',     type: 'string',  requiredEnvVar: 'REQUIRE_DB' },
    // validate: per-field predicate. Return a string to fail, undefined to pass.
    // Joins the same collected-error list as type/required failures. The value
    // arrives as `unknown` (ConfigSchema erases the field generic), so narrow it:
    region:    { env: 'REGION',     type: 'string',  default: 'us-east-1',
                 validate: (v: unknown) =>
                   (v as string).startsWith('us-') ? undefined : 'must be a US region' },
  });
  // cfg.port is number, cfg.serviceId is string, cfg.debug is boolean, cfg.features is unknown.
} catch (e) {
  if (e instanceof ConfigValidationError) console.error(e.errors);   // string[] of all failures
  throw e;
}
```

**context/request-context** (per-request AsyncLocalStorage context):
```ts
import {
  requestContextMiddleware, withRequestContextRawHttp,
  getCurrentRequestContext, getCorrelationId, getUserId,
} from '@connorhoehn/service-runtime';

// Express: install once at the top of the middleware chain. Reads (or generates)
// x-correlation-id, echoes it on the response, and binds the context for the
// rest of the request lifetime.
app.use(requestContextMiddleware());

// Raw-http: wrap the entire handler instead of mounting middleware.
server.on('request', withRequestContextRawHttp(async (req, res) => {
  // Anywhere downstream — including across async hops — these accessors work
  // without threading req through every layer:
  log.info({ cid: getCorrelationId(), uid: getUserId() }, 'handling request');
  const ctx = getCurrentRequestContext();         // full context for advanced use
  ctx?.metadata.set('feature.flag.x', true);      // per-request scratch space
}));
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
