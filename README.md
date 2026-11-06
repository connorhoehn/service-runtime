# @connorhoehn/service-runtime

A small TypeScript library of building blocks that backend services share:
signed service-to-service requests (the `X-Service-Auth` HMAC envelope), JWT
verification, webhook signatures, structured logging and health checks,
graceful shutdown, typed config loading and per-request context.

Use it when you are starting a new Node service and want these pieces without
rewriting them, or when two services need to prove to each other who is calling.
It is a library only. It never starts a server or opens a connection on import.

## What's in the repo

- `src/` - the library source, one folder or file per feature.
- `test/` - Jest tests, one test file per source module.
- `dist/` - compiled output. It is committed so installing from git needs no build.
- `scripts/` - a check that rejects machine-local `file:` or `link:` dependencies.
- `CHANGELOG.md` - release notes.

## Getting started

Install it as a git dependency:

```sh
npm install github:connorhoehn/service-runtime
```

Three entry points keep Express out of services that do not use it:

- `@connorhoehn/service-runtime` - transport-neutral code: service auth, logging
  and health, webhook signatures, shutdown, spans, config, JWT verifier core.
- `@connorhoehn/service-runtime/express` - Express middleware.
- `@connorhoehn/service-runtime/raw-http` - helpers for Node's built-in `http` server.

Smaller subpaths also exist: `/signing` (request signing only), `/capabilities`
(static checks that a provider offers what a feature needs) and `/work`
(lease-based ownership of a unit of work).

To work on the library itself:

```sh
npm install
npm run build       # compile src/ into dist/
npm test            # Jest
npm run typecheck   # tsc --noEmit
npm run lint        # ESLint
```

Rebuild and commit `dist/` together with any change to `src/`.

## Usage

Sign a request on the caller side and verify it on the receiver. The signature
covers the audience, HTTP method, path with query string, and body, so a
captured header cannot be reused for a different request.

```ts
import {
  SERVICE_AUTH_HEADER,
  signServiceRequest,
  verifyServiceRequest,
} from '@connorhoehn/service-runtime/signing';

// Caller
const body = JSON.stringify({ name: 'nightly' });
const header = signServiceRequest(
  { method: 'POST', target: '/jobs?dryRun=1', body },
  { secret: process.env.SERVICE_AUTH_SECRET!, serviceId: 'scheduler', audience: 'job-api' },
);
await fetch('https://job-api.internal/jobs?dryRun=1', {
  method: 'POST',
  body,
  headers: { [SERVICE_AUTH_HEADER]: header, 'content-type': 'application/json' },
});

// Receiver: pass the raw body exactly as it arrived, before any JSON parsing.
const result = verifyServiceRequest(
  req.headers['x-service-auth'] as string,
  { method: req.method, target: req.url, body: rawBody },
  { secret: process.env.SERVICE_AUTH_SECRET!, allowedServices: ['scheduler'], audience: 'job-api' },
);
if (!result.ok) {
  // result.reason is 'malformed', 'stale', 'future-skew', 'unknown-service' or 'bad-signature'
} else {
  // result.serviceId is the verified caller
}
```

A signature is valid for 60 seconds and can be replayed inside that window, so
handlers that change data should be idempotent. To rotate a secret, pass an
array of secrets to the verifier. The lower-level `signEnvelope` and
`verifyEnvelope` sign an arbitrary payload instead of an HTTP request.

## Related repositories

- Uses `connorhoehn/distributed-core` for the OpenTelemetry span helpers.
- Consumed by `connorhoehn/realtime-modules`, `connorhoehn/platform-api`,
  `connorhoehn/realtime-examples`, `connorhoehnslalom/message-queue`,
  `connorhoehnslalom/event-catalog` and `connorhoehnslalom/aws-agentcore`.

## License

MIT
