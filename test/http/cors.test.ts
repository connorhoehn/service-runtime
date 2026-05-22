// test/http/cors.test.ts

import type { IncomingMessage, ServerResponse } from 'http';
import { createCorsMiddleware } from '../../src/http/cors';

function makeReq(opts: { origin?: string; method?: string } = {}): IncomingMessage {
  return {
    headers: { ...(opts.origin ? { origin: opts.origin } : {}) },
    method: opts.method ?? 'GET',
    url: '/',
  } as unknown as IncomingMessage;
}

function makeRes(): { _headers: Record<string, string>; _statusCode: number; _ended: boolean } & ServerResponse {
  const obj = {
    _headers: {} as Record<string, string>,
    _statusCode: 200,
    _ended: false,
    headersSent: false,
  };
  const res = obj as unknown as ServerResponse & typeof obj;
  (res as unknown as { writeHead: (code: number) => void }).writeHead = function (code: number) {
    obj._statusCode = code;
  };
  (res as unknown as { setHeader: (name: string, value: string) => void }).setHeader = function (name: string, value: string) {
    obj._headers[name] = value;
  };
  (res as unknown as { end: () => void }).end = function () {
    obj._ended = true;
  };
  return res as unknown as { _headers: Record<string, string>; _statusCode: number; _ended: boolean } & ServerResponse;
}

const noop = jest.fn();

describe('createCorsMiddleware', () => {
  it('sets Access-Control-Allow-Origin for a matching origin', () => {
    const wrap = createCorsMiddleware({ origins: ['https://app.example.com'] });
    const req = makeReq({ origin: 'https://app.example.com' });
    const res = makeRes();

    wrap(noop)(req, res);
    expect(res._headers['Access-Control-Allow-Origin']).toBe('https://app.example.com');
  });

  it('does not set CORS headers for an unknown origin', () => {
    const wrap = createCorsMiddleware({ origins: ['https://app.example.com'] });
    const req = makeReq({ origin: 'https://evil.example.com' });
    const res = makeRes();

    wrap(noop)(req, res);
    expect(res._headers['Access-Control-Allow-Origin']).toBeUndefined();
  });

  it('responds 204 to OPTIONS preflight', () => {
    const wrap = createCorsMiddleware({ origins: ['*'] });
    const req = makeReq({ origin: 'https://anywhere.com', method: 'OPTIONS' });
    const res = makeRes();
    const handler = jest.fn();

    wrap(handler)(req, res);
    expect(res._statusCode).toBe(204);
    expect(res._ended).toBe(true);
    expect(handler).not.toHaveBeenCalled();
  });

  it('reflects wildcard origin when origins = ["*"]', () => {
    const wrap = createCorsMiddleware({ origins: ['*'] });
    const req = makeReq({ origin: 'https://anything.io' });
    const res = makeRes();

    wrap(noop)(req, res);
    expect(res._headers['Access-Control-Allow-Origin']).toBe('https://anything.io');
  });

  it('sets credentials header when credentials=true', () => {
    const wrap = createCorsMiddleware({ origins: ['https://app.example.com'], credentials: true });
    const req = makeReq({ origin: 'https://app.example.com' });
    const res = makeRes();

    wrap(noop)(req, res);
    expect(res._headers['Access-Control-Allow-Credentials']).toBe('true');
  });
});
