import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  requireServiceAuthRawHttp,
  signEnvelope,
  signServiceRequest,
  SERVICE_AUTH_HEADER,
} from '../../src';
import { __internal as gateInternal } from '../../src/auth/require-service-auth-raw-http';

// ---------------------------------------------------------------------------
// Minimal req/res fakes — the wrapper only touches `req.method`, `req.url`,
// `req.headers`, the data/end/error events, and the `writeHead`/`end` writer
// surface. A small fake covers it faithfully without a supertest devDep.
// ---------------------------------------------------------------------------

interface FakeRes {
  statusCode: number | null;
  headers: Record<string, string>;
  body: string;
  ended: boolean;
  headersSent: boolean;
  writableEnded: boolean;
  writeHead: (status: number, headers?: Record<string, string>) => FakeRes;
  end: (chunk?: string) => FakeRes;
}

function makeRes(): FakeRes {
  const res: FakeRes = {
    statusCode: null,
    headers: {},
    body: '',
    ended: false,
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      res.statusCode = status;
      if (headers) Object.assign(res.headers, headers);
      res.headersSent = true;
      return res;
    },
    end(chunk) {
      if (chunk !== undefined) res.body += chunk;
      res.ended = true;
      res.writableEnded = true;
      return res;
    },
  };
  return res;
}

function makeReq(opts: {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: string;
  emitError?: Error;
}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage & EventEmitter;
  req.method = opts.method ?? 'POST';
  req.url = opts.url ?? '/internal/test';
  req.headers = opts.headers ?? {};
  setImmediate(() => {
    if (opts.emitError) {
      req.emit('error', opts.emitError);
      return;
    }
    if (opts.body) req.emit('data', Buffer.from(opts.body));
    req.emit('end');
  });
  return req;
}

function makeLogger() {
  return { warn: jest.fn(), error: jest.fn(), info: jest.fn(), debug: jest.fn() };
}

function parseBody(res: FakeRes): unknown {
  return res.body ? JSON.parse(res.body) : null;
}

async function waitForEnd(res: FakeRes): Promise<void> {
  for (let i = 0; i < 50; i++) {
    if (res.ended) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('response never ended');
}

const SECRET = 'test-secret-that-is-at-least-32-bytes-long';
const OTHER_SECRET = 'another-secret-also-at-least-32-bytes-long!';
const SERVICE = 'orchestrator';
const AUDIENCE = 'realtime-gateway';
const HDR = SERVICE_AUTH_HEADER.toLowerCase();

function sign(
  method: string,
  target: string,
  body = '',
  opts: { secret?: string; serviceId?: string; audience?: string } = {},
): string {
  return signServiceRequest(
    { method, target, body },
    {
      secret: opts.secret ?? SECRET,
      serviceId: opts.serviceId ?? SERVICE,
      audience: opts.audience ?? AUDIENCE,
    },
  );
}

async function run(
  gate: (req: IncomingMessage, res: ServerResponse) => void,
  reqOpts: Parameters<typeof makeReq>[0],
): Promise<FakeRes> {
  const res = makeRes();
  gate(makeReq(reqOpts), res as unknown as ServerResponse);
  await waitForEnd(res);
  return res;
}

function okHandler() {
  return jest.fn((_req: unknown, res: ServerResponse) => {
    res.writeHead(200);
    res.end('ok');
  });
}

beforeEach(() => {
  gateInternal.resetForTests();
});

// ---------------------------------------------------------------------------
// The acceptance checks from fix package 13
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — request binding (package 13)', () => {
  it('a captured header replayed against a different path is refused', async () => {
    const body = JSON.stringify({ channel: 'a' });
    const header = sign('POST', '/internal/publish', body);
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });

    const res = await run(gate, {
      method: 'POST',
      url: '/internal/postmortem',
      headers: { [HDR]: header, 'content-type': 'application/json' },
      body,
    });

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toEqual({ error: 'SERVICE_AUTH_INVALID' });
  });

  it('a header replayed with a different method, query or audience is refused', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });

    const wrongMethod = await run(gate, {
      method: 'DELETE', url: '/internal/x', headers: { [HDR]: sign('POST', '/internal/x') },
    });
    const wrongQuery = await run(gate, {
      method: 'GET', url: '/internal/x?all=1', headers: { [HDR]: sign('GET', '/internal/x') },
    });
    const wrongAudience = await run(gate, {
      method: 'GET', url: '/internal/x',
      headers: { [HDR]: sign('GET', '/internal/x', '', { audience: 'message-queue' }) },
    });

    for (const res of [wrongMethod, wrongQuery, wrongAudience]) {
      expect(res.statusCode).toBe(401);
    }
    expect(handler).not.toHaveBeenCalled();
  });

  it('the same request replayed within the window on POST is refused', async () => {
    const body = JSON.stringify({ n: 1 });
    const header = sign('POST', '/internal/notify', body);
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    const reqOpts = { method: 'POST', url: '/internal/notify', headers: { [HDR]: header }, body };

    const first = await run(gate, reqOpts);
    const second = await run(gate, reqOpts);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(401);
    expect(parseBody(second)).toEqual({ error: 'SERVICE_AUTH_INVALID' });
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('the replay cache is process-wide, so a gate built per request still refuses the replay', async () => {
    const header = sign('POST', '/internal/notify', '');
    const handler = okHandler();
    const reqOpts = { method: 'POST', url: '/internal/notify', headers: { [HDR]: header } };

    const first = await run(requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE }), reqOpts);
    const second = await run(requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE }), reqOpts);

    expect(first.statusCode).toBe(200);
    expect(second.statusCode).toBe(401);
  });

  it('a repeated GET is not treated as a replay', async () => {
    const header = sign('GET', '/internal/capabilities');
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    const reqOpts = { method: 'GET', url: '/internal/capabilities', headers: { [HDR]: header } };

    expect((await run(gate, reqOpts)).statusCode).toBe(200);
    expect((await run(gate, reqOpts)).statusCode).toBe(200);
  });

  it('replayWindowSec: 0 turns the nonce cache off', async () => {
    const header = sign('POST', '/internal/notify');
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, {
      secret: SECRET, audience: AUDIENCE, replayWindowSec: 0,
    });
    const reqOpts = { method: 'POST', url: '/internal/notify', headers: { [HDR]: header } };

    expect((await run(gate, reqOpts)).statusCode).toBe(200);
    expect((await run(gate, reqOpts)).statusCode).toBe(200);
  });

  it('a 10-byte secret is rejected at configuration', () => {
    expect(() => requireServiceAuthRawHttp(okHandler(), { secret: '0123456789', audience: AUDIENCE }))
      .toThrow(/at least 32 bytes/);
    expect(() => requireServiceAuthRawHttp(okHandler(), { secret: [SECRET, '0123456789'], audience: AUDIENCE }))
      .toThrow(/at least 32 bytes/);
    expect(() => requireServiceAuthRawHttp(okHandler(), {
      serviceSecrets: { orchestrator: '0123456789' }, audience: AUDIENCE,
    })).toThrow(/at least 32 bytes/);
  });

  it('the configuration error never echoes the secret', () => {
    expect(() => requireServiceAuthRawHttp(okHandler(), { secret: 'tiny-secret', audience: AUDIENCE }))
      .toThrow(expect.objectContaining({ message: expect.not.stringContaining('tiny-secret') }));
  });

  it('a secret without an audience is rejected at configuration', () => {
    expect(() => requireServiceAuthRawHttp(okHandler(), { secret: SECRET }))
      .toThrow(/audience is required/);
  });

  it('a legacy body-only envelope passes only with the flag', async () => {
    const body = JSON.stringify({ hello: 'world' });
    const legacyHeader = signEnvelope(body, { secret: SECRET, serviceId: SERVICE });
    const reqOpts = {
      method: 'POST', url: '/internal/legacy',
      headers: { [HDR]: legacyHeader, 'content-type': 'application/json' }, body,
    };

    const strictHandler = okHandler();
    const strict = await run(
      requireServiceAuthRawHttp(strictHandler, { secret: SECRET, audience: AUDIENCE }),
      reqOpts,
    );
    expect(strict.statusCode).toBe(401);
    expect(strictHandler).not.toHaveBeenCalled();

    gateInternal.resetForTests();
    const logger = makeLogger();
    const legacyHandler = okHandler();
    const legacy = await run(
      requireServiceAuthRawHttp(legacyHandler, {
        secret: SECRET, audience: AUDIENCE, legacyBodyOnly: true, logger,
      }),
      reqOpts,
    );
    expect(legacy.statusCode).toBe(200);
    expect(legacyHandler).toHaveBeenCalledTimes(1);
    const ctx = (legacyHandler.mock.calls[0][0] as unknown as { serviceContext: Record<string, unknown> }).serviceContext;
    expect(ctx.binding).toBe('legacy-body');
    expect(ctx.body).toEqual({ hello: 'world' });
  });

  it('the legacy deprecation line is logged once per process per service', async () => {
    const logger = makeLogger();
    const gate = requireServiceAuthRawHttp(okHandler(), {
      secret: SECRET, audience: AUDIENCE, legacyBodyOnly: true, logger,
    });
    // GETs so the replay cache does not interfere.
    for (let i = 0; i < 3; i++) {
      const res = await run(gate, {
        method: 'GET', url: '/internal/legacy',
        headers: { [HDR]: signEnvelope('', { secret: SECRET, serviceId: SERVICE }) },
      });
      expect(res.statusCode).toBe(200);
    }
    const deprecations = logger.warn.mock.calls.filter((c) => /deprecated/i.test(String(c[0])));
    expect(deprecations).toHaveLength(1);
    expect(deprecations[0][1]).toEqual(expect.objectContaining({ service: SERVICE }));
  });

  it('a legacy envelope is still subject to the replay cache on POST', async () => {
    const legacyHeader = signEnvelope('', { secret: SECRET, serviceId: SERVICE });
    const gate = requireServiceAuthRawHttp(okHandler(), {
      secret: SECRET, audience: AUDIENCE, legacyBodyOnly: true, logger: makeLogger(),
    });
    const reqOpts = { method: 'POST', url: '/internal/a', headers: { [HDR]: legacyHeader } };
    expect((await run(gate, reqOpts)).statusCode).toBe(200);
    expect((await run(gate, reqOpts)).statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Unconfigured posture: fail closed regardless of NODE_ENV
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — posture: no secret configured', () => {
  it('no secret with NODE_ENV unset is 503', async () => {
    const handler = jest.fn();
    const gate = requireServiceAuthRawHttp(handler, { nodeEnv: undefined, disabled: false });
    const res = await run(gate, {});
    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(parseBody(res)).toEqual(expect.objectContaining({ code: 'AUTH_NOT_CONFIGURED' }));
  });

  it('no secret with NODE_ENV=development is still 503', async () => {
    const handler = jest.fn();
    const res = await run(requireServiceAuthRawHttp(handler, { nodeEnv: 'development', disabled: false }), {});
    expect(res.statusCode).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it('whitespace-only secret is treated as unset → 503', async () => {
    const res = await run(requireServiceAuthRawHttp(jest.fn(), { secret: '   ', disabled: false }), {});
    expect(res.statusCode).toBe(503);
  });

  it('reads SERVICE_AUTH_DISABLED from the environment when the option is omitted', async () => {
    const prev = process.env.SERVICE_AUTH_DISABLED;
    try {
      delete process.env.SERVICE_AUTH_DISABLED;
      expect((await run(requireServiceAuthRawHttp(okHandler(), { nodeEnv: 'test' }), {})).statusCode).toBe(503);
      process.env.SERVICE_AUTH_DISABLED = '1';
      expect((await run(requireServiceAuthRawHttp(okHandler(), { nodeEnv: 'test' }), {})).statusCode).toBe(503);
      process.env.SERVICE_AUTH_DISABLED = 'true';
      expect((await run(requireServiceAuthRawHttp(okHandler(), { nodeEnv: 'test' }), {})).statusCode).toBe(200);
    } finally {
      if (prev === undefined) delete process.env.SERVICE_AUTH_DISABLED;
      else process.env.SERVICE_AUTH_DISABLED = prev;
    }
  });

  it('SERVICE_AUTH_DISABLED=true with no secret passes through with a warning', async () => {
    const logger = makeLogger();
    const handler = okHandler();
    const res = await run(
      requireServiceAuthRawHttp(handler, { disabled: true, nodeEnv: 'development', logger }),
      { url: '/internal/postmortem' },
    );
    expect(res.statusCode).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).toMatch(/SERVICE_AUTH_DISABLED/);
  });

  it('SERVICE_AUTH_DISABLED=true is refused when NODE_ENV=production', async () => {
    const handler = jest.fn();
    const res = await run(requireServiceAuthRawHttp(handler, { disabled: true, nodeEnv: 'production' }), {});
    expect(res.statusCode).toBe(503);
    expect(handler).not.toHaveBeenCalled();
  });

  it('SERVICE_AUTH_DISABLED=true does not bypass a configured secret', async () => {
    const handler = jest.fn();
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, disabled: true }),
      { method: 'GET' },
    );
    expect(res.statusCode).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Happy path and context
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — happy path', () => {
  it('valid request-bound header → handler called with serviceContext', async () => {
    const payload = { hello: 'world' };
    const body = JSON.stringify(payload);
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    const res = await run(gate, {
      method: 'POST', url: '/internal/x?y=1',
      headers: { [HDR]: sign('POST', '/internal/x?y=1', body), 'content-type': 'application/json' },
      body,
    });

    expect(res.statusCode).toBe(200);
    const ctx = (handler.mock.calls[0][0] as unknown as { serviceContext: Record<string, unknown> }).serviceContext;
    expect(ctx.service).toBe(SERVICE);
    expect(typeof ctx.signedAt).toBe('number');
    expect(ctx.body).toEqual(payload);
    expect(ctx.binding).toBe('request');
  });

  it('non-JSON content-type → serviceContext.body undefined', async () => {
    const body = 'raw-octet-payload';
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    await run(gate, {
      method: 'PUT', url: '/internal/raw',
      headers: { [HDR]: sign('PUT', '/internal/raw', body), 'content-type': 'application/octet-stream' },
      body,
    });
    const ctx = (handler.mock.calls[0][0] as unknown as { serviceContext: Record<string, unknown> }).serviceContext;
    expect(ctx.body).toBeUndefined();
  });

  it('accepts a rotated secret array', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: [OTHER_SECRET, SECRET], audience: AUDIENCE });
    const res = await run(gate, { method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i') } });
    expect(res.statusCode).toBe(200);
  });

  it('duplicate X-Service-Auth headers (array) — uses the first value', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    const req = makeReq({ method: 'GET', url: '/i' });
    (req.headers as unknown as Record<string, string[]>)[HDR] = [sign('GET', '/i'), 'v1.attacker.123.AAAA'];
    const res = makeRes();
    gate(req, res as unknown as ServerResponse);
    await waitForEnd(res);
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Allow-list and per-service secrets
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — services', () => {
  it('oncall-cli is no longer allowed by default', async () => {
    const handler = jest.fn();
    const gate = requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE });
    const res = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'oncall-cli' }) },
    });
    expect(res.statusCode).toBe(401);
    expect(handler).not.toHaveBeenCalled();
  });

  it('oncall-cli passes when listed explicitly in allowedServices', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, {
      secret: SECRET, audience: AUDIENCE, allowedServices: ['orchestrator', 'oncall-cli'],
    });
    const res = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'oncall-cli' }) },
    });
    expect(res.statusCode).toBe(200);
  });

  it('per-service secret: the claimed service must sign with its own secret', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      serviceSecrets: { 'platform-api': OTHER_SECRET },
      allowedServices: ['orchestrator', 'platform-api'],
      audience: AUDIENCE,
    });

    // platform-api signing with the shared secret is refused...
    const shared = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'platform-api' }) },
    });
    // ...and orchestrator cannot borrow platform-api's secret...
    const borrowed = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { secret: OTHER_SECRET }) },
    });
    // ...while each service with its own secret passes.
    const own = await run(gate, {
      method: 'GET', url: '/i',
      headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'platform-api', secret: OTHER_SECRET }) },
    });
    const orchestrator = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i') },
    });

    expect(shared.statusCode).toBe(401);
    expect(borrowed.statusCode).toBe(401);
    expect(own.statusCode).toBe(200);
    expect(orchestrator.statusCode).toBe(200);
  });

  it('per-service secrets alone configure the gate; their keys form the default allow-list', async () => {
    const handler = okHandler();
    const gate = requireServiceAuthRawHttp(handler, {
      serviceSecrets: { 'orgiq-middleware': [OTHER_SECRET, SECRET] },
      audience: AUDIENCE,
    });
    const ok = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'orgiq-middleware' }) },
    });
    const orchestrator = await run(gate, {
      method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i') },
    });
    expect(ok.statusCode).toBe(200);
    expect(orchestrator.statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Failure responses
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — failures', () => {
  it('missing header → generic 401', async () => {
    const res = await run(requireServiceAuthRawHttp(jest.fn(), { secret: SECRET, audience: AUDIENCE }), {});
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toEqual({ error: 'SERVICE_AUTH_INVALID' });
  });

  it('tampered body → generic 401; the reason goes to debug only', async () => {
    const header = sign('POST', '/i', JSON.stringify({ amount: 100 }));
    const logger = makeLogger();
    const handler = jest.fn();
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, logger }),
      { method: 'POST', url: '/i', headers: { [HDR]: header }, body: JSON.stringify({ amount: 9999 }) },
    );
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toEqual({ error: 'SERVICE_AUTH_INVALID' });
    expect(res.body).not.toMatch(/bad-signature/);
    expect(logger.debug).toHaveBeenCalledWith(
      expect.stringMatching(/verification failed/),
      expect.objectContaining({ reason: 'bad-signature' }),
    );
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('unknown service → the same generic 401 as a bad signature', async () => {
    const logger = makeLogger();
    const res = await run(
      requireServiceAuthRawHttp(jest.fn(), { secret: SECRET, audience: AUDIENCE, logger }),
      { method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i', '', { serviceId: 'rogue' }) } },
    );
    expect(parseBody(res)).toEqual({ error: 'SERVICE_AUTH_INVALID' });
    expect(logger.debug).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ reason: 'unknown-service' }),
    );
  });

  it('the body cap applies before verification → 413, handler not called', async () => {
    const handler = jest.fn();
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, maxBytes: 16 }),
      { method: 'POST', url: '/i', headers: { [HDR]: 'v1.orchestrator.1.AAAA' }, body: 'x'.repeat(64) },
    );
    expect(res.statusCode).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });

  it('an injected readBody is held to the same cap', async () => {
    const handler = jest.fn();
    const res = await run(
      requireServiceAuthRawHttp(handler, {
        secret: SECRET, audience: AUDIENCE, maxBytes: 16, readBody: async () => 'y'.repeat(64),
      }),
      { method: 'POST', url: '/i', headers: { [HDR]: 'v1.orchestrator.1.AAAA' } },
    );
    expect(res.statusCode).toBe(413);
    expect(handler).not.toHaveBeenCalled();
  });

  it('stream error during body read → 400 BODY_READ_FAILED', async () => {
    const logger = makeLogger();
    const handler = jest.fn();
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, logger }),
      { headers: { [HDR]: 'v1.orchestrator.1.AAAA' }, emitError: new Error('socket hang up') },
    );
    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(parseBody(res)).toEqual({ error: 'bad_request', code: 'BODY_READ_FAILED' });
  });

  it('an absolute-form request target is refused as malformed', async () => {
    const res = await run(
      requireServiceAuthRawHttp(jest.fn(), { secret: SECRET, audience: AUDIENCE }),
      { method: 'GET', url: 'http://evil.example/i', headers: { [HDR]: sign('GET', '/i') } },
    );
    expect(res.statusCode).toBe(401);
  });
});

// ---------------------------------------------------------------------------
// Handler error propagation
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — handler error propagation', () => {
  it('handler throw → 500 + logger.error', async () => {
    const logger = makeLogger();
    const handler = jest.fn(() => {
      throw new Error('handler exploded');
    });
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, logger }),
      { method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i') } },
    );
    expect(res.statusCode).toBe(500);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringMatching(/gate pipeline error/),
      expect.objectContaining({ error: 'handler exploded' }),
    );
  });

  it('handler throw after writing headers → no double write', async () => {
    const logger = makeLogger();
    const handler = jest.fn((_req: unknown, res: ServerResponse) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      throw new Error('mid-flight failure');
    });
    const res = await run(
      requireServiceAuthRawHttp(handler, { secret: SECRET, audience: AUDIENCE, logger }),
      { method: 'GET', url: '/i', headers: { [HDR]: sign('GET', '/i') } },
    );
    expect(res.statusCode).toBe(200);
    expect(logger.error).toHaveBeenCalled();
  });
});

describe('requireServiceAuthRawHttp — input validation', () => {
  it('non-function handler throws synchronously at construction', () => {
    expect(() =>
      requireServiceAuthRawHttp(
        'not a function' as unknown as Parameters<typeof requireServiceAuthRawHttp>[0],
        { secret: SECRET, audience: AUDIENCE },
      ),
    ).toThrow(/handler must be a function/);
  });
});
