import { createHmac } from 'crypto';
import {
  signEnvelope,
  verifyEnvelope,
  __internal,
  SERVICE_AUTH_HEADER,
  CORRELATION_ID_HEADER,
} from '../src/service-auth';

describe('wire-protocol header constants', () => {
  it('SERVICE_AUTH_HEADER is the exact expected HTTP header name', () => {
    expect(SERVICE_AUTH_HEADER).toBe('X-Service-Auth');
  });

  it('CORRELATION_ID_HEADER is the exact expected HTTP header name', () => {
    expect(CORRELATION_ID_HEADER).toBe('x-correlation-id');
  });
});

const SECRET = 'shhhh-this-is-not-the-real-secret';
const SERVICE = 'edge-gateway';
const ALLOWED = ['edge-gateway', 'realtime-fanout', 'platform-api'];

describe('signEnvelope / verifyEnvelope — happy path', () => {
  it('round-trips a string payload', () => {
    const payload = 'channel:abc|seq:42|body:hello';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('round-trips an object payload via canonical JSON', () => {
    const payload = { channel: 'abc', seq: 42, body: 'hello' };
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('MAC input is "<serviceId>.<unixTsSec>.<canonicalPayload>" (wire-format contract)', () => {
    const payload = 'wire-format-test-vector';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const [, svcId, tsStr, macB64] = header.split('.');
    const expectedMac = createHmac('sha256', SECRET)
      .update(`${svcId}.${tsStr}.${payload}`)
      .digest();
    expect(macB64).toBe(__internal.base64url(expectedMac));
  });

  it('canonicalisation is key-order-independent', () => {
    const payloadA = { a: 1, b: 2, nested: { x: 10, y: 20 } };
    const payloadB = { nested: { y: 20, x: 10 }, b: 2, a: 1 };
    const header = signEnvelope(payloadA, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload: payloadB,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('round-trips an empty string payload (MAC input is "svc.ts." with trailing dot)', () => {
    const header = signEnvelope('', { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, { secret: SECRET, allowedServices: ALLOWED, payload: '' });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('round-trips a payload containing an array of objects', () => {
    const payload = { events: [{ type: 'click', userId: 'u1' }, { type: 'view', userId: 'u2' }] };
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, { secret: SECRET, allowedServices: ALLOWED, payload });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('key order inside array elements does not affect verification (canonical form)', () => {
    const signed  = { events: [{ userId: 'u1', type: 'click' }] };
    const verified = { events: [{ type: 'click', userId: 'u1' }] };
    const header = signEnvelope(signed, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, { secret: SECRET, allowedServices: ALLOWED, payload: verified });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('string payload signed ≠ object verified (type-isolation: no coercion)', () => {
    const header = signEnvelope('user-123', { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, { secret: SECRET, allowedServices: ALLOWED, payload: { id: 'user-123' } });
    expect(result).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('object payload signed ≠ string verified (type-isolation: no coercion)', () => {
    const header = signEnvelope({ id: 'user-123' }, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, { secret: SECRET, allowedServices: ALLOWED, payload: 'user-123' });
    expect(result).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('header format matches v1.<svc>.<ts>.<b64url(32 bytes)>', () => {
    const header = signEnvelope('x', { secret: SECRET, serviceId: SERVICE });
    const parts = header.split('.');
    expect(parts).toHaveLength(4);
    expect(parts[0]).toBe('v1');
    expect(parts[1]).toBe(SERVICE);
    expect(parts[2]).toMatch(/^\d+$/);
    // base64url-decoded MAC must be 32 bytes (HMAC-SHA256 digest size)
    const mac = __internal.base64urlDecode(parts[3]);
    expect(mac).not.toBeNull();
    expect(mac!.length).toBe(32);
  });
});

describe('verifyEnvelope — failure modes', () => {
  it('wrong secret → bad-signature', () => {
    const payload = { hello: 'world' };
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: 'a-different-secret',
      allowedServices: ALLOWED,
      payload,
    });
    expect(result).toEqual({ ok: false, reason: 'bad-signature' });
  });

  it('stale timestamp (older than ttlSec) → stale', () => {
    const payload = 'p';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    // Pretend "now" is way in the future, beyond ttlSec
    const futureNowMs = (Math.floor(Date.now() / 1000) + 10_000) * 1000;
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
      ttlSec: 60,
      nowMs: futureNowMs,
    });
    expect(result).toEqual({ ok: false, reason: 'stale' });
  });

  it('future-skew beyond tolerance → future-skew', () => {
    const payload = 'p';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    // Pretend "now" is way in the past, so the header timestamp is in our future
    const pastNowMs = (Math.floor(Date.now() / 1000) - 10_000) * 1000;
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
      toleranceSec: 30,
      nowMs: pastNowMs,
    });
    expect(result).toEqual({ ok: false, reason: 'future-skew' });
  });

  it('future-skew within tolerance → ok', () => {
    const payload = 'p';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    // Header was signed 5s in our "future" — within 30s tolerance
    const slightlyPastNowMs = (Math.floor(Date.now() / 1000) - 5) * 1000;
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
      toleranceSec: 30,
      nowMs: slightlyPastNowMs,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  describe('exact boundary conditions', () => {
    const TTL_SEC = 60;
    const TOLERANCE_SEC = 30;
    const payload = 'boundary-test';

    function tsSec(header: string): number {
      return Number(header.split('.')[2]);
    }

    it('tsSec == nowSec - ttlSec (exactly at stale boundary) → ok', () => {
      const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
      const ts = tsSec(header);
      const result = verifyEnvelope(header, {
        secret: SECRET, allowedServices: ALLOWED, payload,
        ttlSec: TTL_SEC, nowMs: (ts + TTL_SEC) * 1000,
      });
      expect(result).toEqual({ ok: true, serviceId: SERVICE });
    });

    it('tsSec == nowSec - ttlSec - 1 (one second past stale boundary) → stale', () => {
      const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
      const ts = tsSec(header);
      const result = verifyEnvelope(header, {
        secret: SECRET, allowedServices: ALLOWED, payload,
        ttlSec: TTL_SEC, nowMs: (ts + TTL_SEC + 1) * 1000,
      });
      expect(result).toEqual({ ok: false, reason: 'stale' });
    });

    it('tsSec == nowSec + toleranceSec (exactly at future boundary) → ok', () => {
      const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
      const ts = tsSec(header);
      const result = verifyEnvelope(header, {
        secret: SECRET, allowedServices: ALLOWED, payload,
        toleranceSec: TOLERANCE_SEC, nowMs: (ts - TOLERANCE_SEC) * 1000,
      });
      expect(result).toEqual({ ok: true, serviceId: SERVICE });
    });

    it('tsSec == nowSec + toleranceSec + 1 (one second past future boundary) → future-skew', () => {
      const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
      const ts = tsSec(header);
      const result = verifyEnvelope(header, {
        secret: SECRET, allowedServices: ALLOWED, payload,
        toleranceSec: TOLERANCE_SEC, nowMs: (ts - TOLERANCE_SEC - 1) * 1000,
      });
      expect(result).toEqual({ ok: false, reason: 'future-skew' });
    });
  });

  it('unknown service (not in allowedServices) → unknown-service', () => {
    const payload = 'p';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: 'rogue-service' });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload,
    });
    expect(result).toEqual({ ok: false, reason: 'unknown-service' });
  });

  it('allowedServices comparison is case-sensitive (Platform-API ≠ platform-api)', () => {
    const header = signEnvelope('p', { secret: SECRET, serviceId: 'platform-api' });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ['Platform-API'],  // wrong case
      payload: 'p',
    });
    expect(result).toEqual({ ok: false, reason: 'unknown-service' });
  });

  it('tampered payload → bad-signature', () => {
    const original = { amount: 100, to: 'alice' };
    const header = signEnvelope(original, { secret: SECRET, serviceId: SERVICE });
    const tampered = { amount: 9999, to: 'alice' };
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload: tampered,
    });
    expect(result).toEqual({ ok: false, reason: 'bad-signature' });
  });

  describe('malformed headers', () => {
    const cases: Array<[string, unknown]> = [
      ['empty string', ''],
      ['too few segments', 'v1.svc.123'],
      ['too many segments', 'v1.svc.123.mac.extra'],
      ['wrong version', 'v2.svc.123.AAAA'],
      ['non-numeric timestamp', 'v1.svc.notanumber.AAAA'],
      ['empty serviceId', 'v1..123.AAAA'],
      ['empty tsStr', 'v1.svc..AAAA'],
      ['empty macB64', 'v1.svc.123.'],
      ['Infinity timestamp (astronomically large digit string)', `v1.svc.${'9'.repeat(400)}.AAAA`],
      ['mac with non-base64url chars', 'v1.svc.123.!!!badmac!!!'],
      ['mac wrong length (not 32 bytes after decode)', 'v1.svc.123.QUFB'], // "AAA" → 3 bytes
      // Non-string inputs: Express req.headers values are string | string[] | undefined;
      // the runtime typeof guard must handle all three without throwing.
      ['undefined header (header absent from request)', undefined],
      ['null header', null],
      ['string[] header (header sent twice — duplicate HTTP headers)', ['v1.svc.123.abc', 'v1.svc.456.def']],
    ];
    for (const [name, header] of cases) {
      it(`malformed: ${name}`, () => {
        const result = verifyEnvelope(header as unknown as string, {
          secret: SECRET,
          allowedServices: ALLOWED,
          payload: 'p',
        });
        expect(result).toEqual({ ok: false, reason: 'malformed' });
      });
    }
  });
});

describe('key rotation — dual-acceptance window', () => {
  it('verifier accepts header signed with either the old or new secret', () => {
    const OLD = 'old-secret-being-retired';
    const NEW = 'new-secret-rolling-out';
    const payload = { evt: 'channel.message' };

    const headerOld = signEnvelope(payload, { secret: OLD, serviceId: SERVICE });
    const headerNew = signEnvelope(payload, { secret: NEW, serviceId: SERVICE });

    const verifierOpts = {
      secret: [NEW, OLD],
      allowedServices: ALLOWED,
      payload,
    };

    expect(verifyEnvelope(headerOld, verifierOpts)).toEqual({ ok: true, serviceId: SERVICE });
    expect(verifyEnvelope(headerNew, verifierOpts)).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('empty secret array throws (rotation misconfiguration is caught, not silently bad-signature)', () => {
    const payload = 'p';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    expect(() => verifyEnvelope(header, {
      secret: [],
      allowedServices: ALLOWED,
      payload,
    })).toThrow(/secret.*non-empty array/);
  });

  it('once oldSecret is dropped, headers signed with it stop verifying', () => {
    const OLD = 'old-secret';
    const NEW = 'new-secret';
    const payload = 'p';

    const headerOld = signEnvelope(payload, { secret: OLD, serviceId: SERVICE });
    const result = verifyEnvelope(headerOld, {
      secret: [NEW], // post-rotation: only the new secret is accepted
      allowedServices: ALLOWED,
      payload,
    });
    expect(result).toEqual({ ok: false, reason: 'bad-signature' });
  });
});

describe('signEnvelope — ttlSec is informational only', () => {
  it('signer ttlSec does not constrain the token — verifier default 300s window applies', () => {
    // Passing ttlSec: 1 to signEnvelope is informational; it has no effect on the
    // token structure. The verifier's ttlSec (default 300s) controls expiry.
    const header = signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: 1 });
    const result = verifyEnvelope(header, {
      secret: SECRET,
      allowedServices: ALLOWED,
      payload: 'p',
      // no ttlSec override — verifier uses default 300s, NOT the signer's ttlSec: 1
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });
});

describe('signEnvelope — input validation', () => {
  it('throws when secret is an empty string', () => {
    expect(() => signEnvelope('p', { secret: '', serviceId: SERVICE })).toThrow();
  });

  it('throws when secret is whitespace-only', () => {
    expect(() => signEnvelope('p', { secret: '   ', serviceId: SERVICE })).toThrow(/secret/i);
  });

  it('throws when serviceId is an empty string', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: '' })).toThrow();
  });

  it('throws when serviceId is whitespace-only', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: '   ' })).toThrow(/serviceId/i);
  });

  it('throws when serviceId contains a dot (wire-format delimiter guard)', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: 'foo.bar' })).toThrow(/\./);
  });

  it('does not throw for a hyphenated serviceId (hyphens are valid)', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: 'foo-bar' })).not.toThrow();
  });
});

describe('signEnvelope — ttlSec input validation', () => {
  it('throws when ttlSec is NaN', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: NaN }))
      .toThrow(/ttlSec.*finite/);
  });

  it('throws when ttlSec is negative', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: -1 }))
      .toThrow(/ttlSec.*non-negative/);
  });

  it('throws when ttlSec is Infinity', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: Infinity }))
      .toThrow(/ttlSec.*finite/);
  });

  it('throws when ttlSec is -Infinity', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: -Infinity }))
      .toThrow(/ttlSec/);
  });

  it('throws when ttlSec is a string (wrong type)', () => {
    expect(() => signEnvelope('p', {
      secret: SECRET, serviceId: SERVICE,
      ttlSec: '300' as unknown as number,
    })).toThrow(/ttlSec/);
  });

  it('accepts ttlSec=0 (boundary — zero is allowed, mirrors verifier behavior)', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE, ttlSec: 0 })).not.toThrow();
  });

  it('accepts ttlSec omitted (the common case)', () => {
    expect(() => signEnvelope('p', { secret: SECRET, serviceId: SERVICE })).not.toThrow();
  });
});

describe('verifyEnvelope — secret input validation', () => {
  const goodHeader = signEnvelope('p', { secret: SECRET, serviceId: SERVICE });
  const baseOpts = { allowedServices: ALLOWED, payload: 'p' };

  it('throws when secret is undefined', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
    } as unknown as Parameters<typeof verifyEnvelope>[1])).toThrow(/secret/);
  });

  it('throws when secret is null', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
      secret: null as unknown as string,
    })).toThrow(/secret/);
  });

  it('throws when secret is an empty string', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, secret: '' }))
      .toThrow(/secret.*non-empty/);
  });

  it('throws when secret is whitespace-only', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, secret: '   ' }))
      .toThrow(/secret.*non-empty/);
  });

  it('throws when secret is a number (wrong type)', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
      secret: 42 as unknown as string,
    })).toThrow(/secret/);
  });

  it('throws when secret array contains an empty string', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, secret: [SECRET, ''] }))
      .toThrow(/secret.*non-empty array/);
  });

  it('throws when secret array contains a whitespace-only entry', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, secret: [SECRET, '   '] }))
      .toThrow(/secret.*non-empty array/);
  });

  it('throws when secret array contains a non-string entry', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
      secret: [SECRET, 42 as unknown as string],
    })).toThrow(/secret.*non-empty array/);
  });

  it('opts is required (undefined opts throws a clear error)', () => {
    expect(() => verifyEnvelope(goodHeader, undefined as unknown as Parameters<typeof verifyEnvelope>[1]))
      .toThrow(/opts is required/);
  });
});

describe('verifyEnvelope — allowedServices input validation', () => {
  const goodHeader = signEnvelope('p', { secret: SECRET, serviceId: SERVICE });

  it('throws when allowedServices is undefined', () => {
    expect(() => verifyEnvelope(goodHeader, {
      secret: SECRET,
      payload: 'p',
    } as unknown as Parameters<typeof verifyEnvelope>[1])).toThrow(/allowedServices/);
  });

  it('throws when allowedServices is an empty array', () => {
    expect(() => verifyEnvelope(goodHeader, {
      secret: SECRET,
      allowedServices: [],
      payload: 'p',
    })).toThrow(/allowedServices/);
  });

  it('throws when allowedServices is a string (not an array)', () => {
    expect(() => verifyEnvelope(goodHeader, {
      secret: SECRET,
      allowedServices: SERVICE as unknown as string[],
      payload: 'p',
    })).toThrow(/allowedServices/);
  });

  it('throws when allowedServices contains a non-string entry', () => {
    expect(() => verifyEnvelope(goodHeader, {
      secret: SECRET,
      allowedServices: [SERVICE, 42 as unknown as string],
      payload: 'p',
    })).toThrow(/allowedServices/);
  });

  it('throws when allowedServices contains a whitespace-only string', () => {
    expect(() => verifyEnvelope(goodHeader, {
      secret: SECRET,
      allowedServices: [SERVICE, '   '],
      payload: 'p',
    })).toThrow(/allowedServices/);
  });
});

describe('verifyEnvelope — ttlSec / toleranceSec input validation', () => {
  const goodHeader = signEnvelope('p', { secret: SECRET, serviceId: SERVICE });
  const baseOpts = { secret: SECRET, allowedServices: ALLOWED, payload: 'p' };

  it('throws when ttlSec is NaN (silent-replay-bypass guard)', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, ttlSec: NaN }))
      .toThrow(/ttlSec.*finite/);
  });

  it('throws when ttlSec is negative', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, ttlSec: -1 }))
      .toThrow(/ttlSec.*non-negative/);
  });

  it('throws when ttlSec is Infinity', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, ttlSec: Infinity }))
      .toThrow(/ttlSec.*finite/);
  });

  it('throws when ttlSec is -Infinity', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, ttlSec: -Infinity }))
      .toThrow(/ttlSec/);
  });

  it('throws when ttlSec is a string (wrong type)', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
      ttlSec: '300' as unknown as number,
    })).toThrow(/ttlSec/);
  });

  it('accepts ttlSec=0 (boundary — guard allows zero, staleness fires for any past-second timestamp)', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, ttlSec: 0 })).not.toThrow();
  });

  it('throws when toleranceSec is NaN', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, toleranceSec: NaN }))
      .toThrow(/toleranceSec.*finite/);
  });

  it('throws when toleranceSec is negative', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, toleranceSec: -5 }))
      .toThrow(/toleranceSec.*non-negative/);
  });

  it('throws when toleranceSec is Infinity', () => {
    expect(() => verifyEnvelope(goodHeader, { ...baseOpts, toleranceSec: Infinity }))
      .toThrow(/toleranceSec.*finite/);
  });

  it('throws when toleranceSec is a string', () => {
    expect(() => verifyEnvelope(goodHeader, {
      ...baseOpts,
      toleranceSec: '30' as unknown as number,
    })).toThrow(/toleranceSec/);
  });

  it('omitting ttlSec / toleranceSec keeps default behaviour (non-breaking)', () => {
    const result = verifyEnvelope(goodHeader, baseOpts);
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });
});

describe('__internal.base64urlDecode — codec contract', () => {
  it('round-trips a Buffer through base64url encode then decode', () => {
    const original = Buffer.from([0x01, 0x02, 0x03, 0xfe, 0xff]);
    const encoded = __internal.base64url(original);
    const decoded = __internal.base64urlDecode(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded!.equals(original)).toBe(true);
  });

  it('empty string → null', () => {
    expect(__internal.base64urlDecode('')).toBeNull();
  });

  it('standard base64 padding character (=) → null', () => {
    // base64url strips padding; a literal = is not in [A-Za-z0-9_-]
    expect(__internal.base64urlDecode('QUFB=')).toBeNull();
  });

  it('non-base64url characters (!, +, /) → null', () => {
    expect(__internal.base64urlDecode('abc!')).toBeNull();
    expect(__internal.base64urlDecode('ab+c')).toBeNull();
    expect(__internal.base64urlDecode('ab/c')).toBeNull();
  });

  it('known 4-char input decodes to 3 bytes', () => {
    // 'QUFB' is base64 for [0x41, 0x41, 0x41] (three ASCII 'A' bytes)
    const decoded = __internal.base64urlDecode('QUFB');
    expect(decoded).not.toBeNull();
    expect(decoded!.length).toBe(3);
    expect(decoded!.every((b) => b === 0x41)).toBe(true);
  });
});

describe('canonicalisation edge cases', () => {
  it('omits undefined object values (mirrors JSON.stringify behaviour)', () => {
    const c = __internal.canonicalise({ a: 1, b: undefined, c: 3 });
    expect(c).toBe('{"a":1,"c":3}');
  });

  it('serialises arrays positionally', () => {
    const c = __internal.canonicalise({ xs: [3, 1, 2] });
    expect(c).toBe('{"xs":[3,1,2]}');
  });

  it('passes strings through unchanged', () => {
    expect(__internal.canonicalise('raw-string')).toBe('raw-string');
  });

  it('sorts object keys alphabetically regardless of insertion order', () => {
    const c = __internal.canonicalise({ z: 9, a: 1, m: 5 });
    expect(c).toBe('{"a":1,"m":5,"z":9}');
  });

  it('recursively sorts keys inside objects nested within arrays', () => {
    const c = __internal.canonicalise({ list: [{ b: 1, a: 2 }, { d: 3, c: 4 }] });
    expect(c).toBe('{"list":[{"a":2,"b":1},{"c":4,"d":3}]}');
  });

  it('handles null and boolean primitive values with sorted keys', () => {
    const c = __internal.canonicalise({ z: null, a: true, m: false });
    expect(c).toBe('{"a":true,"m":false,"z":null}');
  });

  it('throws for Date values (would silently serialize as {})', () => {
    expect(() => __internal.canonicalise({ ts: new Date() })).toThrow(/non-plain object.*Date/);
  });

  it('throws for Map values (would silently serialize as {})', () => {
    expect(() => __internal.canonicalise({ m: new Map([['a', 1]]) })).toThrow(/non-plain object.*Map/);
  });

  it('throws for Set values (would silently serialize as {})', () => {
    expect(() => __internal.canonicalise({ s: new Set([1, 2]) })).toThrow(/non-plain object.*Set/);
  });

  it('throws for RegExp values (would silently serialize as {})', () => {
    expect(() => __internal.canonicalise({ r: /foo/i })).toThrow(/non-plain object.*RegExp/);
  });

  it('non-plain object with inaccessible constructor name falls back to "unknown"', () => {
    // Object.create(Object.create(null)) has a non-null, non-Object.prototype
    // prototype with no constructor property in the chain — hits the ?? 'unknown' branch.
    const nullProtoParent = Object.create(null);
    const obj = Object.create(nullProtoParent) as object;
    expect(() => __internal.canonicalise(obj)).toThrow(/non-plain object.*unknown/);
  });

  it('plain object {} passes without throwing', () => {
    expect(() => __internal.canonicalise({ a: 1 })).not.toThrow();
  });

  it('null-prototype object is treated as plain and keys are sorted', () => {
    const obj = Object.assign(Object.create(null) as object, { z: 1, a: 2 });
    expect(__internal.canonicalise(obj)).toBe('{"a":2,"z":1}');
  });

  it('circular plain object throws a clear error (not a stack overflow)', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => __internal.canonicalise(a)).toThrow(/circular/i);
  });

  it('circular array throws a clear error', () => {
    const arr: unknown[] = [];
    arr.push(arr);
    expect(() => __internal.canonicalise({ list: arr })).toThrow(/circular/i);
  });

  it('diamond pattern (shared sub-object, not circular) does not throw', () => {
    const shared = { v: 1 };
    expect(() => __internal.canonicalise({ b: shared, c: shared })).not.toThrow();
  });
});

describe('verifyEnvelope — default ttlSec=300 and toleranceSec=30', () => {
  // Pins the private DEFAULT_TTL_SEC and DEFAULT_TOLERANCE_SEC constants.
  // All other timing tests pass explicit values; this block is the only place
  // that asserts what callers receive when they omit ttlSec / toleranceSec.
  const payload = 'default-timeout-test';

  function ts(header: string): number {
    return Number(header.split('.')[2]);
  }

  it('token signed 301s ago → stale (DEFAULT_TTL_SEC=300)', () => {
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET, allowedServices: ALLOWED, payload,
      nowMs: (ts(header) + 301) * 1000,
    });
    expect(result).toEqual({ ok: false, reason: 'stale' });
  });

  it('token signed 299s ago → ok (within DEFAULT_TTL_SEC=300 window)', () => {
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET, allowedServices: ALLOWED, payload,
      nowMs: (ts(header) + 299) * 1000,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });

  it('token 31s in the future → future-skew (DEFAULT_TOLERANCE_SEC=30)', () => {
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    // nowMs is 31s before the token timestamp — token appears 31s in our future
    const result = verifyEnvelope(header, {
      secret: SECRET, allowedServices: ALLOWED, payload,
      nowMs: (ts(header) - 31) * 1000,
    });
    expect(result).toEqual({ ok: false, reason: 'future-skew' });
  });

  it('token 29s in the future → ok (within DEFAULT_TOLERANCE_SEC=30 window)', () => {
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });
    const result = verifyEnvelope(header, {
      secret: SECRET, allowedServices: ALLOWED, payload,
      nowMs: (ts(header) - 29) * 1000,
    });
    expect(result).toEqual({ ok: true, serviceId: SERVICE });
  });
});
