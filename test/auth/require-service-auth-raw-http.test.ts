import { EventEmitter } from 'events';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  requireServiceAuthRawHttp,
  signEnvelope,
  SERVICE_AUTH_HEADER,
} from '../../src';

// ---------------------------------------------------------------------------
// Minimal req/res fakes — keeping this in-test instead of pulling in supertest
// because the wrapper only touches `req.headers`, `req.url`, the data/end
// events, and the `writeHead`/`end` writer surface. A 30-line fake covers it
// faithfully and avoids adding a devDep just for one test file.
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
  headers?: Record<string, string>;
  url?: string;
  bodyChunks?: Buffer[];
  emitError?: Error;
}): IncomingMessage {
  const req = new EventEmitter() as IncomingMessage & EventEmitter;
  req.headers = opts.headers ?? {};
  req.url = opts.url ?? '/test';
  // The wrapper reads body via the data/end events. Schedule them on the next
  // tick so the wrapper has time to attach listeners.
  setImmediate(() => {
    if (opts.emitError) {
      req.emit('error', opts.emitError);
      return;
    }
    for (const chunk of opts.bodyChunks ?? []) {
      req.emit('data', chunk);
    }
    req.emit('end');
  });
  return req;
}

function makeLogger() {
  return {
    warn: jest.fn(),
    error: jest.fn(),
    info: jest.fn(),
  };
}

function parseBody(res: FakeRes): unknown {
  if (!res.body) return null;
  return JSON.parse(res.body);
}

// Polls until res.ended is true. Wrapper's pipeline is async (body read +
// JSON parse), so tests need a short await loop. Cap at 50 ticks.
async function waitForEnd(res: FakeRes): Promise<void> {
  for (let i = 0; i < 50; i++) {
    if (res.ended) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error('response never ended');
}

const SECRET = 'shhhh-this-is-not-the-real-secret';
const SERVICE = 'orchestrator';

// ---------------------------------------------------------------------------
// Happy path
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — happy path', () => {
  it('valid envelope → calls handler with req.serviceContext attached', async () => {
    const payload = { hello: 'world' };
    const bodyStr = JSON.stringify(payload);
    const header = signEnvelope(bodyStr, { secret: SECRET, serviceId: SERVICE });

    const handler = jest.fn((req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
      nodeEnv: 'production',
    });

    const req = makeReq({
      headers: {
        [SERVICE_AUTH_HEADER.toLowerCase()]: header,
        'content-type': 'application/json',
      },
      bodyChunks: [Buffer.from(bodyStr)],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    const passedReq = handler.mock.calls[0][0];
    expect(passedReq.serviceContext.service).toBe(SERVICE);
    expect(typeof passedReq.serviceContext.signedAt).toBe('number');
    expect(passedReq.serviceContext.body).toEqual(payload);
    expect(res.statusCode).toBe(200);
  });

  it('non-JSON content-type → handler still invoked; serviceContext.body left undefined', async () => {
    const bodyStr = 'raw-octet-payload-not-json';
    const header = signEnvelope(bodyStr, { secret: SECRET, serviceId: SERVICE });

    const handler = jest.fn((_req, res) => {
      res.writeHead(204);
      res.end();
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
    });

    const req = makeReq({
      headers: {
        [SERVICE_AUTH_HEADER.toLowerCase()]: header,
        'content-type': 'application/octet-stream',
      },
      bodyChunks: [Buffer.from(bodyStr)],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    const passedReq = handler.mock.calls[0][0];
    expect(passedReq.serviceContext.service).toBe(SERVICE);
    expect(passedReq.serviceContext.body).toBeUndefined();
    expect(res.statusCode).toBe(204);
  });

  it('allowedServices defaults to ["orchestrator","oncall-cli"] when omitted (gateway parity)', async () => {
    const bodyStr = '';
    const header = signEnvelope(bodyStr, { secret: SECRET, serviceId: 'oncall-cli' });

    const handler = jest.fn((_req, res) => {
      res.writeHead(200);
      res.end();
    });
    const middleware = requireServiceAuthRawHttp(handler, { secret: SECRET });

    const req = makeReq({
      headers: { [SERVICE_AUTH_HEADER.toLowerCase()]: header },
      bodyChunks: [],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Posture matrix — unconfigured (no secret)
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — posture: secret unset', () => {
  it('dev (no secret) → pass through with warn log; handler called', async () => {
    const logger = makeLogger();
    const handler = jest.fn((_req, res) => {
      res.writeHead(200);
      res.end('dev-ok');
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      logger,
      nodeEnv: 'development',
    });

    const req = makeReq({ url: '/internal/postmortem' });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn.mock.calls[0][0]).toMatch(/SERVICE_AUTH_SECRET unset/);
  });

  it('prod (no secret) → 503 AUTH_NOT_CONFIGURED; handler NOT called', async () => {
    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      nodeEnv: 'production',
    });

    const req = makeReq({});
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(parseBody(res)).toEqual({
      error: 'service_unavailable',
      code: 'AUTH_NOT_CONFIGURED',
      message: 'SERVICE_AUTH_SECRET unset in production',
    });
  });

  it('whitespace-only secret in prod treated as unset → 503', async () => {
    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: '   ',
      nodeEnv: 'production',
    });

    const req = makeReq({});
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
  });
});

// ---------------------------------------------------------------------------
// Failure: bad envelope, missing header
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — verification failures', () => {
  it('missing X-Service-Auth header → 401 reason=missing-header', async () => {
    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
    });

    const req = makeReq({});
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toEqual({
      error: 'unauthorized',
      code: 'AUTH_FAILED',
      reason: 'missing-header',
    });
  });

  it('signature mismatch (tampered body) → 401 reason=bad-signature; warn logged', async () => {
    const signedBody = JSON.stringify({ amount: 100 });
    const header = signEnvelope(signedBody, { secret: SECRET, serviceId: SERVICE });
    // Receiver gets a different body than what was signed.
    const tamperedBody = JSON.stringify({ amount: 9999 });

    const logger = makeLogger();
    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
      logger,
    });

    const req = makeReq({
      headers: {
        [SERVICE_AUTH_HEADER.toLowerCase()]: header,
        'content-type': 'application/json',
      },
      bodyChunks: [Buffer.from(tamperedBody)],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(parseBody(res)).toEqual({
      error: 'unauthorized',
      code: 'AUTH_FAILED',
      reason: 'bad-signature',
    });
    expect(logger.warn).toHaveBeenCalled();
  });

  it('service not in allowedServices → 401 reason=unknown-service', async () => {
    const bodyStr = '';
    const header = signEnvelope(bodyStr, { secret: SECRET, serviceId: 'rogue-service' });

    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: ['orchestrator'],
    });

    const req = makeReq({
      headers: { [SERVICE_AUTH_HEADER.toLowerCase()]: header },
      bodyChunks: [],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect((parseBody(res) as { reason: string }).reason).toBe('unknown-service');
  });

  it('allowedServices filter — allowed service passes', async () => {
    const bodyStr = '';
    const header = signEnvelope(bodyStr, { secret: SECRET, serviceId: 'platform-api' });

    const handler = jest.fn((_req, res) => {
      res.writeHead(200);
      res.end();
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: ['platform-api', 'orchestrator'],
    });

    const req = makeReq({
      headers: { [SERVICE_AUTH_HEADER.toLowerCase()]: header },
      bodyChunks: [],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
  });

  it('duplicate X-Service-Auth headers (array) — uses first value', async () => {
    const bodyStr = '';
    const validHeader = signEnvelope(bodyStr, { secret: SECRET, serviceId: SERVICE });

    const handler = jest.fn((_req, res) => {
      res.writeHead(200);
      res.end();
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
    });

    // Node represents duplicate headers as `string[]`; the wrapper must pick
    // the first and verify against that, matching gateway behavior.
    const req = makeReq({
      headers: {},
      bodyChunks: [],
    });
    // Manually set array-shaped header (makeReq's Record<string,string> won't).
    (req.headers as unknown as Record<string, string[]>)[
      SERVICE_AUTH_HEADER.toLowerCase()
    ] = [validHeader, 'v1.attacker.123.AAAA'];

    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// Body read failure
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — body read failure', () => {
  it('stream error during body read → 400 BODY_READ_FAILED; handler not called', async () => {
    const logger = makeLogger();
    const handler = jest.fn();
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
      logger,
    });

    const req = makeReq({
      headers: {
        // Need a non-empty header to get past the missing-header gate.
        [SERVICE_AUTH_HEADER.toLowerCase()]: 'v1.orchestrator.1.AAAA',
      },
      emitError: new Error('socket hang up'),
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(400);
    expect(parseBody(res)).toEqual({
      error: 'bad_request',
      code: 'BODY_READ_FAILED',
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(/failed to read request body/),
      expect.objectContaining({ error: 'socket hang up' }),
    );
  });
});

// ---------------------------------------------------------------------------
// Handler error propagation
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — handler error propagation', () => {
  it('handler throw → wrapper writes a 500 + logs via logger.error (response never left hanging)', async () => {
    const payload = '';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });

    // Wrapper's contract: bare http.createServer callers have no Express-style
    // error path, so a handler throw must NOT leak as an unhandled rejection
    // (would hang the socket until idle-timeout). We catch + write 500.
    const logger = makeLogger();
    const handler = jest.fn(() => {
      throw new Error('handler exploded');
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
      logger,
    });

    const req = makeReq({
      headers: { [SERVICE_AUTH_HEADER.toLowerCase()]: header },
      bodyChunks: [],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(500);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringMatching(/gate pipeline error/),
      expect.objectContaining({ error: 'handler exploded' }),
    );
  });

  it('handler throw after writing partial response → wrapper does not double-write', async () => {
    const payload = '';
    const header = signEnvelope(payload, { secret: SECRET, serviceId: SERVICE });

    const logger = makeLogger();
    const handler = jest.fn((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      // Partial write commits headers — wrapper must not try to writeHead(500).
      throw new Error('mid-flight failure');
    });
    const middleware = requireServiceAuthRawHttp(handler, {
      secret: SECRET,
      allowedServices: [SERVICE],
      logger,
    });

    const req = makeReq({
      headers: { [SERVICE_AUTH_HEADER.toLowerCase()]: header },
      bodyChunks: [],
    });
    const res = makeRes();
    middleware(req, res as unknown as ServerResponse);
    await waitForEnd(res);

    expect(res.statusCode).toBe(200);
    expect(logger.error).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

describe('requireServiceAuthRawHttp — input validation', () => {
  it('non-function handler throws synchronously at construction', () => {
    expect(() =>
      requireServiceAuthRawHttp(
        'not a function' as unknown as Parameters<typeof requireServiceAuthRawHttp>[0],
        { secret: SECRET },
      ),
    ).toThrow(/handler must be a function/);
  });
});
