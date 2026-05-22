// test/auth/express-jwt.test.ts
//
// Tests for requireJwtExpress Express middleware.
// Uses lightweight mock req/res objects instead of supertest to avoid
// spinning up an actual HTTP server.

import type { Request, Response, NextFunction } from 'express';
import { requireJwtExpress } from '../../src/auth/express-jwt';
import { JwtVerifyError } from '../../src/auth/verify-jwt';
import type { JwtVerifier, JwtPayload } from '../../src/auth/verify-jwt';

// ----- Helpers -----

function makeReq(authHeader?: string, extra: Record<string, string> = {}): Request {
  return {
    headers: {
      ...(authHeader !== undefined ? { authorization: authHeader } : {}),
      ...extra,
    },
  } as unknown as Request;
}

interface MockRes {
  _statusCode: number;
  _body: unknown;
  _ended: boolean;
  status(code: number): MockRes;
  json(body: unknown): MockRes;
  end(): MockRes;
}

function makeRes(): MockRes & Response {
  const state: { _statusCode: number; _body: unknown; _ended: boolean; _chainedStatus: number | null } = {
    _statusCode: 200,
    _body: undefined,
    _ended: false,
    _chainedStatus: null,
  };

  const res: MockRes = {
    get _statusCode() { return state._chainedStatus ?? state._statusCode; },
    get _body() { return state._body; },
    get _ended() { return state._ended; },
    status(code: number) {
      state._chainedStatus = code;
      return res;
    },
    json(body: unknown) {
      state._statusCode = state._chainedStatus ?? state._statusCode;
      state._chainedStatus = null;
      state._body = body;
      state._ended = true;
      return res;
    },
    end() {
      state._ended = true;
      return res;
    },
  };
  return res as unknown as MockRes & Response;
}

function settle(): Promise<void> {
  return new Promise((r) => setImmediate(r));
}

// ----- Tests -----

describe('requireJwtExpress', () => {
  it('responds 401 with reason=missing when Authorization header is absent', async () => {
    const verifier: JwtVerifier = jest.fn();
    const middleware = requireJwtExpress(verifier);
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq(); // no auth header
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(res._statusCode).toBe(401);
    expect((res._body as Record<string, unknown>).reason).toBe('missing');
    expect(next).not.toHaveBeenCalled();
  });

  it('responds 401 with reason=missing when header has no Bearer prefix', async () => {
    const verifier: JwtVerifier = jest.fn();
    const middleware = requireJwtExpress(verifier);
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq('Basic dXNlcjpwYXNz');
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(res._statusCode).toBe(401);
    expect((res._body as Record<string, unknown>).reason).toBe('missing');
    expect(verifier).not.toHaveBeenCalled();
  });

  it('calls next() and attaches payload to req.jwt on success (default)', async () => {
    const fakePayload: JwtPayload = { sub: 'user-1', email: 'a@b.com' };
    const verifier: JwtVerifier = jest.fn().mockResolvedValue(fakePayload);
    const middleware = requireJwtExpress(verifier);
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq('Bearer valid-token');
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as Record<string, unknown>).jwt).toEqual(fakePayload);
    expect(res._ended).toBe(false);
  });

  it('attaches payload to req.user when setUserOn=req.user', async () => {
    const fakePayload: JwtPayload = { sub: 'user-2' };
    const verifier: JwtVerifier = jest.fn().mockResolvedValue(fakePayload);
    const middleware = requireJwtExpress(verifier, { setUserOn: 'req.user' });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq('Bearer valid-token');
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(next).toHaveBeenCalledTimes(1);
    expect((req as unknown as Record<string, unknown>).user).toEqual(fakePayload);
  });

  it('responds 401 with reason=expired when verifier throws JwtVerifyError(expired)', async () => {
    const verifier: JwtVerifier = jest
      .fn()
      .mockRejectedValue(new JwtVerifyError('expired', 'token expired'));
    const middleware = requireJwtExpress(verifier);
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq('Bearer expired-token');
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(res._statusCode).toBe(401);
    expect((res._body as Record<string, unknown>).reason).toBe('expired');
    expect(next).not.toHaveBeenCalled();
  });

  it('responds 401 with reason=bad-signature for unknown errors', async () => {
    const verifier: JwtVerifier = jest
      .fn()
      .mockRejectedValue(new Error('unexpected crypto failure'));
    const middleware = requireJwtExpress(verifier);
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq('Bearer garbage');
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(res._statusCode).toBe(401);
    expect((res._body as Record<string, unknown>).reason).toBe('bad-signature');
  });

  it('reads from a custom headerName when specified', async () => {
    const fakePayload: JwtPayload = { sub: 'user-3' };
    const verifier: JwtVerifier = jest.fn().mockResolvedValue(fakePayload);
    const middleware = requireJwtExpress(verifier, { headerName: 'X-Api-Token' });
    const next = jest.fn() as unknown as NextFunction;
    // Authorization absent; custom header present
    const req = makeReq(undefined, { 'x-api-token': 'Bearer custom-token' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);
    await settle();

    expect(next).toHaveBeenCalledTimes(1);
    expect(verifier).toHaveBeenCalledWith('custom-token');
  });
});
