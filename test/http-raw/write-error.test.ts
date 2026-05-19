import type { ServerResponse } from 'http';
import { writeError } from '../../src';

interface FakeRes {
  statusCode: number | null;
  headers: Record<string, string>;
  body: string;
  writableEnded: boolean;
  writeHead: (status: number, headers?: Record<string, string>) => FakeRes;
  end: (chunk?: string) => FakeRes;
}

function makeRes(): FakeRes {
  const res: FakeRes = {
    statusCode: null,
    headers: {},
    body: '',
    writableEnded: false,
    writeHead(status, headers) {
      res.statusCode = status;
      if (headers) Object.assign(res.headers, headers);
      return res;
    },
    end(chunk) {
      if (chunk !== undefined) res.body += chunk;
      res.writableEnded = true;
      return res;
    },
  };
  return res;
}

describe('writeError', () => {
  it('writes a basic error response with just { error }', () => {
    const res = makeRes();
    writeError(res as unknown as ServerResponse, 400, 'bad_request');
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: 'bad_request' });
  });

  it('includes code when provided', () => {
    const res = makeRes();
    writeError(res as unknown as ServerResponse, 401, 'unauthorized', { code: 'AUTH_FAILED' });
    expect(res.statusCode).toBe(401);
    expect(JSON.parse(res.body)).toEqual({ error: 'unauthorized', code: 'AUTH_FAILED' });
  });

  it('includes details when provided (alongside code)', () => {
    const res = makeRes();
    writeError(res as unknown as ServerResponse, 422, 'validation_failed', {
      code: 'INVALID_BODY',
      details: { field: 'email', reason: 'malformed' },
    });
    expect(res.statusCode).toBe(422);
    expect(JSON.parse(res.body)).toEqual({
      error: 'validation_failed',
      code: 'INVALID_BODY',
      details: { field: 'email', reason: 'malformed' },
    });
  });
});
