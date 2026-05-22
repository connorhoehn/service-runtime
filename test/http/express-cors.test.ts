// test/http/express-cors.test.ts
//
// Tests for createCorsMiddlewareExpress.
// Uses lightweight mock req/res objects to avoid a live HTTP server.

import type { Request, Response, NextFunction } from 'express';
import { createCorsMiddlewareExpress } from '../../src/http/express-cors';

// ----- Helpers -----

function makeReq(opts: { origin?: string; method?: string } = {}): Request {
  return {
    headers: { ...(opts.origin !== undefined ? { origin: opts.origin } : {}) },
    method: opts.method ?? 'GET',
    url: '/',
  } as unknown as Request;
}

interface MockRes {
  _headers: Record<string, string | number>;
  _statusCode: number;
  _ended: boolean;
  setHeader(name: string, value: string | number): void;
  status(code: number): MockRes;
  end(): void;
}

function makeRes(): MockRes {
  const state = {
    _headers: {} as Record<string, string | number>,
    _statusCode: 200,
    _ended: false,
    _chainedStatus: null as number | null,
  };
  const res: MockRes = {
    get _headers() { return state._headers; },
    get _statusCode() { return state._chainedStatus ?? state._statusCode; },
    get _ended() { return state._ended; },
    setHeader(name: string, value: string | number) {
      state._headers[name] = value;
    },
    status(code: number) {
      state._chainedStatus = code;
      return res;
    },
    end() {
      state._statusCode = state._chainedStatus ?? state._statusCode;
      state._chainedStatus = null;
      state._ended = true;
    },
  };
  return res;
}

// ----- Tests -----

describe('createCorsMiddlewareExpress', () => {
  it('sets Access-Control-Allow-Origin for a matching origin', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['https://app.example.com'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://app.example.com' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Origin']).toBe('https://app.example.com');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('does not set CORS headers for a disallowed origin', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['https://app.example.com'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://evil.example.com' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Origin']).toBeUndefined();
    // next() still called — CORS blocking is the browser's job
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('responds 204 to OPTIONS preflight and does not call next()', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['*'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://anywhere.com', method: 'OPTIONS' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._statusCode).toBe(204);
    expect(res._ended).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('reflects wildcard origin when origins=["*"]', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['*'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://anything.io' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Origin']).toBe('https://anything.io');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('adds Access-Control-Allow-Credentials when credentials=true', () => {
    const middleware = createCorsMiddlewareExpress({
      origins: ['https://app.example.com'],
      credentials: true,
    });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://app.example.com' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Credentials']).toBe('true');
  });

  it('does not add Credentials header when credentials is not set', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['https://app.example.com'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://app.example.com' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Credentials']).toBeUndefined();
  });

  it('adds Vary: Origin for non-wildcard allow-list', () => {
    const middleware = createCorsMiddlewareExpress({ origins: ['https://a.com', 'https://b.com'] });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://a.com' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Vary']).toBe('Origin');
  });

  it('includes Allow-Methods and Allow-Headers in preflight response', () => {
    const middleware = createCorsMiddlewareExpress({
      origins: ['*'],
      methods: ['GET', 'POST'],
      headers: ['Authorization', 'X-Custom'],
    });
    const next = jest.fn() as unknown as NextFunction;
    const req = makeReq({ origin: 'https://x.com', method: 'OPTIONS' });
    const res = makeRes();

    middleware(req, res as unknown as Response, next);

    expect(res._headers['Access-Control-Allow-Methods']).toBe('GET, POST');
    expect(res._headers['Access-Control-Allow-Headers']).toBe('Authorization, X-Custom');
  });
});
