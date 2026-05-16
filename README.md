# @connorhoehn/service-runtime

Cross-cutting service runtime primitives shared across the platform.
Bundles the Block 0 spike libs (designed for sharing) plus the
webhook-signature helper into a single small package.

## What's in the box

- **`service-auth`** — HMAC-SHA256 envelope for service-to-service auth.
  Wire format `v1.<serviceId>.<unixSec>.<base64url-hmac>`. Replay
  protection via timestamp included in the MAC input. Secret rotation
  via `secret: string | string[]` (verifier accepts list during cutover).
- **`observability-base`** — `createLogger({service, level?, context?})`
  returning a pino-typed logger; `makeHealthHandler({service, version,
  checks, timeoutMs?})` returning an Express handler that emits the
  documented JSON shape with per-check timeout.
- **`webhook-signature`** — GitHub-style `X-...-Signature-256` HMAC
  helpers (`computeSignature`, `computeSignatureHex`, `verifySignature`,
  `generateWebhookSecret`). Used by inbound webhook endpoints; today
  only platform-api's pipeline webhook, but generic enough for any
  service.

## Adopters (today + planned)

| Service | service-auth | observability-base | webhook-signature |
|---|---|---|---|
| platform-api | ✅ in pipeline http-bridge + worker-router | pending migration | ✅ in pipeline webhook |
| pipeline-worker | ✅ via worker-router import | pending | n/a |
| websocket-gateway | pending | ✅ createLogger + makeHealthHandler | n/a |
| edge-gateway (M3) | will adopt | will adopt | possibly |
| realtime-fanout (M3) | will adopt | will adopt | n/a |
| live-video-streaming | possibly | possibly | possibly |

## Migration source

Block 0 spike libs were originally at:
- `platform-api/src/lib/service-auth.ts`
- `platform-api/src/lib/observability-base.ts`
- `platform-api/src/lib/webhookSignature.ts`

Promoted here under M4.3a so pipeline-worker (and every future split
service) consumes them as a versioned dependency rather than forking.

## Local dev

```sh
npm install
npm test            # 90 tests (4 test files, full coverage)
npm run build       # produces dist/
```

## Versioning

Pre-1.0; surface may evolve per consumer pull. Consumers pin
specifically (no `^` ranges) until 1.0.
