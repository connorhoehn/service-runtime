// test/auth/verify-jwt.test.ts
//
// Tests for verify-jwt module.
// The createJwtVerifier unit tests exercise the error classification logic
// without a live JWKS server by mocking jwks-rsa at the module level.
// The requireJwt tests inject a pre-built verifier spy.

import * as jwt from 'jsonwebtoken';
import { generateKeyPairSync } from 'crypto';
import {
  requireJwt,
  JwtVerifyError,
} from '../../src/auth/verify-jwt';
import type { JwtVerifier } from '../../src/auth/verify-jwt';
import type { IncomingMessage, ServerResponse } from 'http';

// Generate an RSA key pair once for the whole suite.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });

const ISSUER = 'https://cognito.example.com/us-east-1_testpool';
const AUDIENCE = 'test-client-id';

function signToken(opts: { expired?: boolean; audience?: string } = {}): string {
  return jwt.sign(
    { sub: 'user-123', email: 'test@example.com' },
    privateKey,
    {
      algorithm: 'RS256',
      issuer: ISSUER,
      audience: opts.audience ?? AUDIENCE,
      expiresIn: opts.expired ? -1 : 3600,
      keyid: 'test-kid',
    } as jwt.SignOptions,
  );
}

// ----- JwtVerifyError -----

describe('JwtVerifyError', () => {
  it('preserves reason and name', () => {
    const err = new JwtVerifyError('expired', 'test msg');
    expect(err.reason).toBe('expired');
    expect(err.name).toBe('JwtVerifyError');
    expect(err.message).toBe('test msg');
    expect(err instanceof Error).toBe(true);
  });

  it('covers all reason literals', () => {
    const reasons = ['missing', 'expired', 'bad-signature', 'wrong-audience'] as const;
    for (const reason of reasons) {
      const e = new JwtVerifyError(reason, reason);
      expect(e.reason).toBe(reason);
    }
  });
});

// ----- requireJwt middleware — uses injected verifier spy -----

function makeFakeRes(): ServerResponse & { _chunks: string[]; _statusCode: number; _ended: boolean } {
  const state = { _chunks: [] as string[], _statusCode: 200, _ended: false, headersSent: false, writableEnded: false };
  return {
    ...state,
    writeHead(code: number) { state._statusCode = code; state.headersSent = true; },
    setHeader() { /* no-op */ },
    end(data?: string) { if (data) state._chunks.push(data); state._ended = true; state.writableEnded = true; },
    get _chunks() { return state._chunks; },
    get _statusCode() { return state._statusCode; },
    get _ended() { return state._ended; },
    get headersSent() { return state.headersSent; },
    get writableEnded() { return state.writableEnded; },
  } as unknown as ServerResponse & { _chunks: string[]; _statusCode: number; _ended: boolean };
}

function makeFakeReq(authHeader?: string): IncomingMessage {
  return {
    headers: authHeader ? { authorization: authHeader } : {},
    url: '/test',
    method: 'GET',
  } as unknown as IncomingMessage;
}

async function settle(): Promise<void> {
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
}

describe('requireJwt middleware', () => {
  it('responds 401 when Authorization header is missing', async () => {
    const verifier: JwtVerifier = jest.fn();
    const middleware = requireJwt(verifier)(async (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const req = makeFakeReq();
    const res = makeFakeRes();

    middleware(req, res);
    await settle();

    expect(res._statusCode).toBe(401);
    const body = JSON.parse(res._chunks[0]);
    expect(body.reason).toBe('missing');
    expect(verifier).not.toHaveBeenCalled();
  });

  it('responds 401 with reason when verifier throws expired', async () => {
    const verifier: JwtVerifier = jest.fn().mockRejectedValue(new JwtVerifyError('expired', 'token expired'));
    const middleware = requireJwt(verifier)(async (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const req = makeFakeReq(`Bearer ${signToken({ expired: true })}`);
    const res = makeFakeRes();

    middleware(req, res);
    await settle();

    expect(res._statusCode).toBe(401);
    const body = JSON.parse(res._chunks[0]);
    expect(body.reason).toBe('expired');
  });

  it('responds 401 with bad-signature reason when verifier throws bad-signature', async () => {
    const verifier: JwtVerifier = jest.fn().mockRejectedValue(new JwtVerifyError('bad-signature', 'invalid'));
    const middleware = requireJwt(verifier)(async (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const req = makeFakeReq('Bearer bad.token.here');
    const res = makeFakeRes();

    middleware(req, res);
    await settle();

    expect(res._statusCode).toBe(401);
    const body = JSON.parse(res._chunks[0]);
    expect(body.reason).toBe('bad-signature');
  });

  it('invokes handler and attaches jwtPayload on success', async () => {
    const fakePayload = { sub: 'u1', email: 'test@x.com' };
    const verifier: JwtVerifier = jest.fn().mockResolvedValue(fakePayload);
    let capturedPayload: unknown;
    const middleware = requireJwt(verifier)(async (req, res) => {
      capturedPayload = (req as IncomingMessage & { jwtPayload?: unknown }).jwtPayload;
      res.writeHead(200);
      res.end('ok');
    });
    const req = makeFakeReq('Bearer valid-token');
    const res = makeFakeRes();

    middleware(req, res);
    await settle();

    expect(capturedPayload).toEqual(fakePayload);
    expect(res._statusCode).toBe(200);
  });

  it('responds 401 when Bearer prefix is missing from Authorization', async () => {
    const verifier: JwtVerifier = jest.fn();
    const middleware = requireJwt(verifier)(async (_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const req = makeFakeReq('Basic dXNlcjpwYXNz');
    const res = makeFakeRes();

    middleware(req, res);
    await settle();

    expect(res._statusCode).toBe(401);
    expect(verifier).not.toHaveBeenCalled();
  });
});
