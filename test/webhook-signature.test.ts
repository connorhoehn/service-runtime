// social-api/src/lib/__tests__/webhookSignature.test.ts
//
// Tests for webhookSignature.ts: HMAC-SHA256 signing, constant-time
// verification, and the rejection paths that guard the webhook route.

import { createHmac } from 'crypto';
import {
  SIGNATURE_HEADER,
  computeSignature,
  computeSignatureHex,
  generateWebhookSecret,
  verifySignature,
} from '../src/webhook-signature';

// ---------------------------------------------------------------------------
// generateWebhookSecret
// ---------------------------------------------------------------------------

describe('generateWebhookSecret', () => {
  it('returns a 64-character lowercase hex string', () => {
    const secret = generateWebhookSecret();
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns a different value on each call', () => {
    const a = generateWebhookSecret();
    const b = generateWebhookSecret();
    expect(a).not.toBe(b);
  });
});

// ---------------------------------------------------------------------------
// computeSignature
// ---------------------------------------------------------------------------

describe('computeSignature', () => {
  it('returns a t=<unix>,sha256=<hex> header', () => {
    const body = Buffer.from('{"event":"test"}');
    const sig = computeSignature('mysecret', body);
    expect(sig).toMatch(/^t=\d+,sha256=[0-9a-f]{64}$/);
  });

  it('throws on empty-string secret (propagates from computeSignatureHex)', () => {
    expect(() => computeSignature('', Buffer.from('x'))).toThrow(
      /secret must be a non-empty, non-whitespace string/,
    );
  });

  it('is deterministic for the same secret + body', () => {
    const body = Buffer.from('hello');
    const a = computeSignature('s3cr3t', body);
    const b = computeSignature('s3cr3t', body);
    expect(a).toBe(b);
  });

  it('differs when the secret changes', () => {
    const body = Buffer.from('hello');
    const a = computeSignature('secretA', body);
    const b = computeSignature('secretB', body);
    expect(a).not.toBe(b);
  });

  it('differs when the body changes', () => {
    const a = computeSignature('secret', Buffer.from('payload-1'));
    const b = computeSignature('secret', Buffer.from('payload-2'));
    expect(a).not.toBe(b);
  });

  it('matches the known HMAC-SHA256 digest for a fixed input', () => {
    // Computed independently: echo -n 'hello' | openssl dgst -sha256 -hmac 'key' => b19c...
    // 0.51: the HMAC covers "<t>.<body>" and the header carries t=.
    const expected = 't=1700000000,sha256=' + createHmac('sha256', 'key').update('1700000000.hello').digest('hex');
    expect(computeSignature('key', Buffer.from('hello'), 1700000000)).toBe(expected);
  });
});

// ---------------------------------------------------------------------------
// computeSignatureHex
// ---------------------------------------------------------------------------

describe('computeSignatureHex', () => {
  it('returns a 64-character lowercase hex string with no prefix', () => {
    const hex = computeSignatureHex('secret', Buffer.from('payload'));
    expect(hex).toMatch(/^[0-9a-f]{64}$/);
  });

  it('keeps its body-only meaning (differs from the timestamped header digest)', () => {
    const body = Buffer.from('hello');
    const hex = computeSignatureHex('key', body);
    expect(hex).toBe(createHmac('sha256', 'key').update('hello').digest('hex'));
    expect(computeSignature('key', body, 1700000000)).not.toContain(hex);
  });

  it('is deterministic for the same inputs', () => {
    const body = Buffer.from('data');
    expect(computeSignatureHex('s', body)).toBe(computeSignatureHex('s', body));
  });

  it('throws on empty-string secret', () => {
    expect(() => computeSignatureHex('', Buffer.from('x'))).toThrow(
      /computeSignatureHex: secret must be a non-empty, non-whitespace string/,
    );
  });

  it('throws on whitespace-only secret', () => {
    expect(() => computeSignatureHex('   ', Buffer.from('x'))).toThrow(
      /computeSignatureHex: secret must be a non-empty, non-whitespace string/,
    );
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['string', 'not-a-buffer'],
    ['plain object', {}],
    ['number', 42],
    ['Uint8Array (not a Buffer)', new Uint8Array([1, 2, 3])],
  ])('throws when rawBody is %s', (_label, badBody) => {
    expect(() => computeSignatureHex('secret', badBody as unknown as Buffer)).toThrow(
      /computeSignatureHex: rawBody must be a Buffer/,
    );
  });

  it('secret guard runs before rawBody guard (empty secret surfaces first)', () => {
    expect(() => computeSignatureHex('', 'not-a-buffer' as unknown as Buffer)).toThrow(
      /computeSignatureHex: secret must be a non-empty, non-whitespace string/,
    );
  });
});

describe('computeSignature', () => {
  it('inherits the rawBody-Buffer guard from computeSignatureHex', () => {
    expect(() => computeSignature('secret', 'not-a-buffer' as unknown as Buffer)).toThrow(
      /computeSignatureHex: rawBody must be a Buffer/,
    );
  });
});

// ---------------------------------------------------------------------------
// verifySignature
// ---------------------------------------------------------------------------

describe('verifySignature', () => {
  const secret = 'test-secret-32bytes-padded-here!';
  const body = Buffer.from('{"event":"pipeline.trigger"}');

  function validHeader(): string {
    return computeSignature(secret, body);
  }

  it('returns true for a correctly signed request', () => {
    expect(verifySignature(secret, body, validHeader())).toBe(true);
  });

  it('returns false when headerValue is undefined', () => {
    expect(verifySignature(secret, body, undefined)).toBe(false);
  });

  it('returns false when headerValue is empty string', () => {
    expect(verifySignature(secret, body, '')).toBe(false);
  });

  it('returns false when the sha256= prefix is missing', () => {
    const noPrefix = validHeader().split('sha256=')[1];
    expect(verifySignature(secret, body, noPrefix)).toBe(false);
  });

  it('refuses the legacy body-only header unless allowLegacyFormat is set', () => {
    const legacy = 'sha256=' + computeSignatureHex(secret, body);
    expect(verifySignature(secret, body, legacy)).toBe(false);
    expect(verifySignature(secret, body, legacy, { allowLegacyFormat: true })).toBe(true);
  });

  it('refuses a timestamp outside the tolerance window', () => {
    const old = computeSignature(secret, body, Math.floor(Date.now() / 1000) - 3600);
    expect(verifySignature(secret, body, old)).toBe(false);
  });

  it('returns false when the digest is wrong', () => {
    expect(verifySignature(secret, body, `t=${Math.floor(Date.now() / 1000)},sha256=` + 'a'.repeat(64))).toBe(false);
  });

  it('returns false when the body has been tampered with', () => {
    const sig = validHeader();
    const tamperedBody = Buffer.from('{"event":"pipeline.cancel"}');
    expect(verifySignature(secret, tamperedBody, sig)).toBe(false);
  });

  it('returns false when the secret is wrong', () => {
    const sig = computeSignature('wrong-secret', body);
    expect(verifySignature(secret, body, sig)).toBe(false);
  });

  it('returns false for a header of different byte-length (short)', () => {
    // Buffer byte-length guard rejects before reaching timingSafeEqual.
    expect(verifySignature(secret, body, 'sha256=abc')).toBe(false);
  });

  it('returns false for a header with same char-length but larger byte-length (multi-byte chars)', () => {
    // 64 × 'é' is 64 chars but 128 UTF-8 bytes: same char count as the real
    // digest, different byte length → returns false.
    const t = validHeader().split(',')[0];
    const multiByteHeader = `${t},sha256=` + 'é'.repeat(64);
    expect(multiByteHeader.length).toBe(validHeader().length); // same char count
    expect(verifySignature(secret, body, multiByteHeader)).toBe(false);
  });

  it('returns true for an empty-body request (ping-style webhook)', () => {
    const emptyBody = Buffer.alloc(0);
    expect(verifySignature(secret, emptyBody, computeSignature(secret, emptyBody))).toBe(true);
  });

  it('returns false when empty-body signature does not match a non-empty body', () => {
    const emptyBody = Buffer.alloc(0);
    const nonEmptyBody = Buffer.from('{"event":"ping"}');
    const emptySig = computeSignature(secret, emptyBody);
    expect(verifySignature(secret, nonEmptyBody, emptySig)).toBe(false);
  });

  it('SIGNATURE_HEADER constant is lowercase (Express header convention)', () => {
    expect(SIGNATURE_HEADER).toBe(SIGNATURE_HEADER.toLowerCase());
    expect(SIGNATURE_HEADER).toBe('x-pipeline-signature-256');
  });

  it('throws on empty-string secret BEFORE evaluating headerValue', () => {
    expect(() => verifySignature('', body, validHeader())).toThrow(
      /verifySignature: secret must be a non-empty, non-whitespace string/,
    );
  });

  it('throws on whitespace-only secret', () => {
    expect(() => verifySignature('   ', body, validHeader())).toThrow(
      /verifySignature: secret must be a non-empty, non-whitespace string/,
    );
  });

  it.each([
    ['undefined', undefined],
    ['null', null],
    ['string', 'not-a-buffer'],
    ['plain object', {}],
    ['number', 42],
    ['Uint8Array (not a Buffer)', new Uint8Array([1, 2, 3])],
  ])('throws when rawBody is %s', (_label, badBody) => {
    expect(() =>
      verifySignature(secret, badBody as unknown as Buffer, validHeader()),
    ).toThrow(/verifySignature: rawBody must be a Buffer/);
  });

  it('secret guard runs before rawBody guard (empty secret surfaces first)', () => {
    expect(() =>
      verifySignature('', 'not-a-buffer' as unknown as Buffer, validHeader()),
    ).toThrow(/verifySignature: secret must be a non-empty, non-whitespace string/);
  });

  it('rawBody guard runs before headerValue check (non-Buffer surfaces over missing header)', () => {
    expect(() =>
      verifySignature(secret, 'not-a-buffer' as unknown as Buffer, undefined),
    ).toThrow(/verifySignature: rawBody must be a Buffer/);
  });
});
