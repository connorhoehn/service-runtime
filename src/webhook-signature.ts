// HMAC-SHA256 signature helpers for inbound webhook verification.
//
// Implementation promoted to distributed-core v0.31.0 so all consumers
// (gateway, platform-api, MNS, MQ, OrgIQ) can import from a single source.
// This module re-exports from DC to preserve backward compatibility for any
// consumer that still imports from `@connorhoehn/service-runtime`.
//
// New code should import directly from `distributed-core`.

export {
  SIGNATURE_HEADER,
  generateWebhookSecret,
  computeSignatureHex,
  computeSignature,
  verifySignature,
} from 'distributed-core';
