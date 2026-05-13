// @connorhoehn/service-runtime — platform service-runtime conventions.
//
// Bundles the cross-cutting primitives every service in the platform needs:
//   - service-auth: HMAC-SHA256 envelope for service-to-service auth
//   - observability-base: pino logger factory + JSON health-handler with
//     per-check timeout
//   - webhook-signature: HMAC-SHA256 helpers for inbound webhook
//     verification (used by pipeline webhook today; LVS / GitHub-style
//     webhooks in any future service)
//
// All three started life as Block 0 spike libs in platform-api/src/lib/
// and graduated to this shared package for M4.3a (the pipeline-worker
// extraction's runtime dependency).

export * from './service-auth';
export * from './observability-base';
export * from './webhook-signature';
