import type { ServerResponse } from 'http';
import { writeJson } from '../../src';

// ---------------------------------------------------------------------------
// Minimal ServerResponse fake — same pattern as the raw-http auth test. The
// helper only touches statusCode/headers via writeHead and the body via end,
// so a 25-line fake is faithful and avoids a supertest devDep just for
// stateless serialization tests.
// ---------------------------------------------------------------------------

interface FakeRes {
  statusCode: number | null;
  headers: Record<string, string>;
  body: string;
  writableEnded: boolean;
  endCalls: number;
  writeHead: (status: number, headers?: Record<string, string>) => FakeRes;
  end: (chunk?: string) => FakeRes;
}

function makeRes(initial?: Partial<FakeRes>): FakeRes {
  const res: FakeRes = {
    statusCode: null,
    headers: {},
    body: '',
    writableEnded: false,
    endCalls: 0,
    writeHead(status, headers) {
      res.statusCode = status;
      if (headers) Object.assign(res.headers, headers);
      return res;
    },
    end(chunk) {
      res.endCalls += 1;
      if (chunk !== undefined) res.body += chunk;
      res.writableEnded = true;
      return res;
    },
    ...initial,
  };
  return res;
}

describe('writeJson', () => {
  it('sets default Content-Type when none provided', () => {
    const res = makeRes();
    writeJson(res as unknown as ServerResponse, 200, { ok: true });
    expect(res.headers['Content-Type']).toBe('application/json; charset=utf-8');
  });

  it('sets the supplied status code', () => {
    const res = makeRes();
    writeJson(res as unknown as ServerResponse, 418, { teapot: true });
    expect(res.statusCode).toBe(418);
  });

  it('serializes the body as JSON in the response payload', () => {
    const res = makeRes();
    writeJson(res as unknown as ServerResponse, 200, { hello: 'world', n: 42 });
    expect(res.body).toBe(JSON.stringify({ hello: 'world', n: 42 }));
  });

  it('merges custom headers with caller winning on Content-Type', () => {
    const res = makeRes();
    writeJson(res as unknown as ServerResponse, 200, { ok: true }, {
      headers: {
        'X-Trace-Id': 'abc',
        'Content-Type': 'application/vnd.api+json',
      },
    });
    expect(res.headers['X-Trace-Id']).toBe('abc');
    expect(res.headers['Content-Type']).toBe('application/vnd.api+json');
  });

  it('is idempotent when res.writableEnded is already true', () => {
    const res = makeRes({ writableEnded: true });
    writeJson(res as unknown as ServerResponse, 500, { error: 'boom' });
    expect(res.endCalls).toBe(0);
    expect(res.statusCode).toBeNull();
    expect(res.body).toBe('');
  });

  it('handles large bodies (multi-KB) without issue', () => {
    const res = makeRes();
    const big = { items: Array.from({ length: 1000 }, (_, i) => ({ i, v: 'x'.repeat(50) })) };
    writeJson(res as unknown as ServerResponse, 200, big);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual(big);
  });
});
