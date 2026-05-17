// HMAC-SHA256 signature helpers for inbound webhook verification.
//
// Convention follows GitHub's webhooks: every request carries an
// `X-Pipeline-Signature-256` header of the form `sha256=<hex>` where the hex
// portion is HMAC-SHA256(secret, raw_request_body). Verification uses
// `crypto.timingSafeEqual` against the recomputed digest to avoid leaking
// information through string-comparison timing.
//
// Secrets are 32-byte (64-hex-char) random values. Whether to accept unsigned
// requests is the caller's routing concern, not this library's.

import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';

/**
 * Header name external systems send the signature in. Exported so the route
 * and the OpenAPI spec stay in lockstep.
 */
export const SIGNATURE_HEADER = 'x-pipeline-signature-256';

/**
 * Mint a fresh webhook secret. 32 random bytes encoded as 64 lowercase hex
 * characters — same shape GitHub uses, plenty of entropy, and copy-pasteable
 * straight into a webhook source's "secret" field.
 */
export function generateWebhookSecret(): string {
  return randomBytes(32).toString('hex');
}

/**
 * Compute the raw HMAC-SHA256 hex digest for a (secret, rawBody) pair,
 * without the `sha256=` prefix. Useful when the caller needs just the digest
 * for logging, forwarding, or building a custom header format.
 *
 * `rawBody` must be a Buffer — passing a string would silently UTF-8-encode
 * through `Hash.update()` and produce a different digest than the same bytes
 * as a Buffer for any non-ASCII content, breaking verification intermittently
 * depending on payload bytes. We throw instead so the type error surfaces at
 * the first call.
 */
export function computeSignatureHex(secret: string, rawBody: Buffer): string {
  if (!secret || !secret.trim()) {
    throw new Error('computeSignatureHex: secret must be a non-empty, non-whitespace string');
  }
  if (!Buffer.isBuffer(rawBody)) {
    throw new Error('computeSignatureHex: rawBody must be a Buffer');
  }
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

/**
 * Compute the canonical signature header value for a (secret, rawBody) pair.
 * Returned as `sha256=<hex>` so callers can compare verbatim against the
 * incoming header. Useful for tests and for any internal call site that
 * forwards a webhook payload back into the route.
 */
export function computeSignature(secret: string, rawBody: Buffer): string {
  return `sha256=${computeSignatureHex(secret, rawBody)}`;
}

/**
 * Constant-time comparison of an incoming `X-Pipeline-Signature-256` header
 * against the digest derived from `(secret, rawBody)`. Returns `false` for
 * any of: missing header, malformed header (no `sha256=` prefix), wrong
 * length, or digest mismatch. Throws on programmer-supplied bad inputs —
 * `secret` empty/whitespace-only (avoid silently accepting an attacker-forged
 * HMAC computed against the same empty key) or `rawBody` not a Buffer
 * (string rawBodies would silently UTF-8-encode and produce different
 * digests for non-ASCII payloads, causing intermittent verification
 * failures). Both surface at the call site rather than at run-time on the
 * first bad payload.
 */
export function verifySignature(
  secret: string,
  rawBody: Buffer,
  headerValue: string | undefined,
): boolean {
  if (!secret || !secret.trim()) {
    throw new Error('verifySignature: secret must be a non-empty, non-whitespace string');
  }
  if (!Buffer.isBuffer(rawBody)) {
    throw new Error('verifySignature: rawBody must be a Buffer');
  }
  if (!headerValue || typeof headerValue !== 'string') return false;
  if (!headerValue.startsWith('sha256=')) return false;

  const expected = computeSignature(secret, rawBody);
  const a = Buffer.from(expected);
  const b = Buffer.from(headerValue);
  // Buffer byte-length must match before timingSafeEqual — multi-byte chars in
  // headerValue can make Buffer.byteLength > string .length, bypassing a
  // char-count check and causing timingSafeEqual to throw.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
