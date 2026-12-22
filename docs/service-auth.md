# Service auth

Services prove who is calling with an HMAC signature in the `X-Service-Auth`
header. It covers the audience, HTTP method, path with query string, and body,
so a captured header cannot be reused for a different request.

`signServiceRequest` and `verifyServiceRequest` (from
`@connorhoehn/service-runtime/signing`) are the two ends. The verifier needs the
raw body exactly as it arrived, before any JSON parsing. On failure
`result.reason` is `malformed`, `stale`, `future-skew`, `unknown-service` or
`bad-signature`; on success `result.serviceId` is the verified caller. To rotate
a secret, pass an array of secrets to the verifier. The lower-level
`signEnvelope` and `verifyEnvelope` sign an arbitrary payload instead of an HTTP
request.

A signature is valid for 60 seconds, and `verifyServiceRequest` alone does not
stop it being replayed inside that window. Make handlers that change data
idempotent, or use the gate below.

## Raw-HTTP gate

`requireServiceAuthRawHttp` from `@connorhoehn/service-runtime/raw-http` wraps a
bare `http.createServer` handler with the same check, plus a 1 MiB body cap
applied before verification and an in-memory replay cache that refuses a header
seen before on POST, PUT, PATCH or DELETE.

```ts
import { requireServiceAuthRawHttp } from '@connorhoehn/service-runtime/raw-http';

const gate = requireServiceAuthRawHttp(handler, {
  audience: 'realtime-gateway',                 // signers use the same string
  secret: process.env.SERVICE_AUTH_SECRET,      // shared, at least 32 bytes
  serviceSecrets: { 'platform-api': process.env.PLATFORM_API_SERVICE_SECRET! },
  allowedServices: ['orchestrator', 'platform-api'],
});
```

With no secret configured the gate answers 503 whatever `NODE_ENV` says. For
local development only, `SERVICE_AUTH_DISABLED=true` lets requests through
unauthenticated; it is refused when `NODE_ENV=production`. Every refusal is a
401 with `{ "error": "SERVICE_AUTH_INVALID" }`; the reason is logged at debug.
The default allow-list is `['orchestrator']` plus the keys of `serviceSecrets`.
To admit another caller, such as an operator's command-line tool, add it to
`allowedServices` and give it its own entry in `serviceSecrets`, so it cannot
present as another service.
