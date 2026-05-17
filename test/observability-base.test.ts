import { Writable } from 'stream';
import { createServer, get as httpGet, IncomingMessage } from 'http';
import type { AddressInfo } from 'net';
import pino from 'pino';
import {
  createLogger,
  CreateLoggerOptions,
  makeHealthHandler,
  HealthCheck,
  HealthCheckResult,
  HealthBody,
  MinimalRequest,
  MinimalResponse,
} from '../src/observability-base';

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

/** Capture-buffer res that records the last status + json body. */
function makeMockRes(): {
  res: MinimalResponse;
  getStatus: () => number | undefined;
  getBody: () => HealthBody | undefined;
} {
  let statusCode: number | undefined;
  let body: HealthBody | undefined;
  const res: MinimalResponse = {
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload as HealthBody;
      return res;
    },
  };
  return { res, getStatus: () => statusCode, getBody: () => body };
}

/** Build a pino logger that writes JSON lines into the provided array. */
function captureLogger(opts: { service: string; level?: string; context?: Record<string, unknown> }) {
  const lines: Array<Record<string, unknown>> = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      try {
        lines.push(JSON.parse(chunk.toString()));
      } catch {
        /* ignore non-JSON lines */
      }
      cb();
    },
  });
  // Mirror createLogger's shape but route to capture stream so we can
  // assert serialized output without re-implementing the function.
  const baseFields: Record<string, unknown> = { service: opts.service, ...(opts.context ?? {}) };
  const logger = pino(
    {
      level: opts.level ?? 'info',
      base: baseFields,
      timestamp: pino.stdTimeFunctions.isoTime,
    },
    stream,
  );
  return { logger, lines };
}

// ---------------------------------------------------------------------
// createLogger
// ---------------------------------------------------------------------

describe('createLogger', () => {
  it('returns a working pino logger with the service bound', () => {
    const log = createLogger({ service: 'test-svc' });
    expect(typeof log.info).toBe('function');
    expect(typeof log.error).toBe('function');
    expect(typeof log.child).toBe('function');
    expect(log.level).toBe('info');
  });

  it('respects the level option', () => {
    const log = createLogger({ service: 'test-svc', level: 'warn' });
    expect(log.level).toBe('warn');
  });

  it('binds context fields to every log line (via capture-stream parity)', () => {
    // The exported createLogger writes to stdout, so we mirror its
    // shape against a capture stream to assert serialized output.
    const { logger, lines } = captureLogger({
      service: 'test-svc',
      context: { correlationId: 'abc-123', region: 'us-east-1' },
    });
    logger.info({ action: 'noop' }, 'hello');
    expect(lines).toHaveLength(1);
    const line = lines[0];
    expect(line.service).toBe('test-svc');
    expect(line.correlationId).toBe('abc-123');
    expect(line.region).toBe('us-east-1');
    expect(line.action).toBe('noop');
    expect(line.msg).toBe('hello');
  });

  it('throws when service is an empty string', () => {
    expect(() => createLogger({ service: '' })).toThrow(/service/i);
  });

  it('throws when service is whitespace-only', () => {
    expect(() => createLogger({ service: '   ' })).toThrow(/service/i);
  });
});

describe('createLogger — opts input validation', () => {
  it('throws when opts is undefined', () => {
    expect(() => createLogger(undefined as unknown as CreateLoggerOptions)).toThrow(
      /createLogger: opts is required/,
    );
  });

  it('throws when opts is null', () => {
    expect(() => createLogger(null as unknown as CreateLoggerOptions)).toThrow(
      /createLogger: opts is required/,
    );
  });

  it('throws when opts is a primitive (string)', () => {
    expect(() => createLogger('svc' as unknown as CreateLoggerOptions)).toThrow(
      /createLogger: opts is required/,
    );
  });

  it('throws when level is the empty string', () => {
    expect(() => createLogger({ service: 'svc', level: '' })).toThrow(
      /createLogger: level must be a non-empty string when provided/,
    );
  });

  it('throws when level is whitespace-only', () => {
    expect(() => createLogger({ service: 'svc', level: '  ' })).toThrow(
      /createLogger: level must be a non-empty string when provided/,
    );
  });

  it('throws when level is a non-string type', () => {
    expect(() => createLogger({ service: 'svc', level: 42 as unknown as string })).toThrow(
      /createLogger: level must be a non-empty string when provided/,
    );
  });

  it('throws when context is null', () => {
    expect(() =>
      createLogger({ service: 'svc', context: null as unknown as Record<string, unknown> }),
    ).toThrow(/createLogger: context must be a plain object when provided/);
  });

  it('throws when context is a string', () => {
    expect(() =>
      createLogger({ service: 'svc', context: 'oops' as unknown as Record<string, unknown> }),
    ).toThrow(/createLogger: context must be a plain object when provided/);
  });

  it('throws when context is an array', () => {
    expect(() =>
      createLogger({
        service: 'svc',
        context: ['a', 'b'] as unknown as Record<string, unknown>,
      }),
    ).toThrow(/createLogger: context must be a plain object when provided/);
  });

  it('accepts undefined level and context (defaults preserved)', () => {
    const log = createLogger({ service: 'baseline' });
    expect(log.level).toBe('info');
  });
});

describe('createLogger — context field merging', () => {
  it('binds context fields into every log line (verified via pino bindings())', () => {
    const log = createLogger({ service: 'ctx-svc', context: { traceId: 'abc-123', region: 'us-east-1' } });
    const bindings = log.bindings();
    expect(bindings.service).toBe('ctx-svc');
    expect(bindings.traceId).toBe('abc-123');
    expect(bindings.region).toBe('us-east-1');
  });

  it('bindings contain only service when no context is provided', () => {
    const log = createLogger({ service: 'bare-svc' });
    const bindings = log.bindings();
    expect(bindings.service).toBe('bare-svc');
    expect(Object.keys(bindings)).toEqual(['service']);
  });

  it('child logger inherits service and context bindings from parent', () => {
    const log = createLogger({ service: 'parent-svc', context: { region: 'us-east-1' } });
    const child = log.child({ requestId: 'req-abc' });
    const bindings = child.bindings();
    expect(bindings.service).toBe('parent-svc');
    expect(bindings.region).toBe('us-east-1');
    expect(bindings.requestId).toBe('req-abc');
  });
});

describe('createLogger — env var fallback', () => {
  const savedLogLevel = process.env.LOG_LEVEL;

  afterEach(() => {
    if (savedLogLevel === undefined) {
      delete process.env.LOG_LEVEL;
    } else {
      process.env.LOG_LEVEL = savedLogLevel;
    }
  });

  it('uses LOG_LEVEL env var when no explicit level is given', () => {
    process.env.LOG_LEVEL = 'debug';
    const log = createLogger({ service: 'env-test' });
    expect(log.level).toBe('debug');
  });

  it('defaults to info when LOG_LEVEL is unset and no explicit level is given', () => {
    delete process.env.LOG_LEVEL;
    const log = createLogger({ service: 'env-test' });
    expect(log.level).toBe('info');
  });

  it('explicit level option takes precedence over LOG_LEVEL env var', () => {
    process.env.LOG_LEVEL = 'error';
    const log = createLogger({ service: 'env-test', level: 'debug' });
    expect(log.level).toBe('debug');  // opts.level wins; LOG_LEVEL is ignored
  });
});

describe('createLogger — development mode (isDev branch)', () => {
  const savedNodeEnv = process.env.NODE_ENV;

  afterEach(() => {
    if (savedNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = savedNodeEnv;
    }
  });

  it('returns a functional logger in NODE_ENV=development with pino-pretty transport', () => {
    process.env.NODE_ENV = 'development';
    const log = createLogger({ service: 'dev-svc' });
    expect(typeof log.info).toBe('function');
    expect(typeof log.error).toBe('function');
    expect(typeof log.child).toBe('function');
    expect(log.level).toBe('info');
  });

  it('respects explicit level option in NODE_ENV=development', () => {
    process.env.NODE_ENV = 'development';
    const log = createLogger({ service: 'dev-svc', level: 'warn' });
    expect(log.level).toBe('warn');
  });
});

// ---------------------------------------------------------------------
// makeHealthHandler
// ---------------------------------------------------------------------

describe('makeHealthHandler', () => {
  const okCheck: HealthCheck = {
    name: 'always-ok',
    check: async () => ({ ok: true, details: { ping: 'pong' } }),
  };

  const failCheck: HealthCheck = {
    name: 'always-fail',
    check: async () => {
      throw new Error('boom');
    },
  };

  const slowCheck: HealthCheck = {
    name: 'always-slow',
    check: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ ok: true }), 250);
      }),
  };

  const degradedCheck: HealthCheck = {
    name: 'always-degraded',
    check: async () => ({ ok: true, degraded: true, details: { queueDepth: 9000 } }),
  };

  it('throws when service is an empty string', () => {
    expect(() => makeHealthHandler({ service: '', version: '1.0.0', checks: [] })).toThrow(/service/i);
  });

  it('throws when service is whitespace-only', () => {
    expect(() => makeHealthHandler({ service: '   ', version: '1.0.0', checks: [] })).toThrow(/service/i);
  });

  it('throws when version is an empty string', () => {
    expect(() => makeHealthHandler({ service: 'svc', version: '', checks: [] })).toThrow(/version/i);
  });

  it('throws when version is whitespace-only', () => {
    expect(() => makeHealthHandler({ service: 'svc', version: '   ', checks: [] })).toThrow(/version/i);
  });

  it('throws when checks is missing', () => {
    expect(() =>
      makeHealthHandler({ service: 'svc', version: '1.0.0' } as unknown as Parameters<typeof makeHealthHandler>[0]),
    ).toThrow(/checks must be an array/i);
  });

  it('throws when checks is not an array', () => {
    expect(() =>
      makeHealthHandler({
        service: 'svc',
        version: '1.0.0',
        checks: 'not-an-array' as unknown as HealthCheck[],
      }),
    ).toThrow(/checks must be an array/i);
  });

  it('throws when a checks[] entry is missing a name', () => {
    expect(() =>
      makeHealthHandler({
        service: 'svc',
        version: '1.0.0',
        checks: [{ check: async () => ({ ok: true }) } as unknown as HealthCheck],
      }),
    ).toThrow(/non-empty string name/i);
  });

  it('throws when a checks[] entry name is whitespace-only', () => {
    expect(() =>
      makeHealthHandler({
        service: 'svc',
        version: '1.0.0',
        checks: [{ name: '   ', check: async () => ({ ok: true }) }],
      }),
    ).toThrow(/non-empty string name/i);
  });

  it('throws when a checks[] entry is missing the check function', () => {
    expect(() =>
      makeHealthHandler({
        service: 'svc',
        version: '1.0.0',
        checks: [{ name: 'db' } as unknown as HealthCheck],
      }),
    ).toThrow(/check 'db' must have a check function/i);
  });

  it('throws when a checks[] entry is null', () => {
    expect(() =>
      makeHealthHandler({
        service: 'svc',
        version: '1.0.0',
        checks: [null as unknown as HealthCheck],
      }),
    ).toThrow(/every checks\[\] entry must be an object/i);
  });

  it('all checks pass → 200 healthy', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [okCheck, { name: 'second-ok', check: async () => ({ ok: true }) }],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(200);
    const body = getBody()!;
    expect(body.status).toBe('healthy');
    expect(body.checks).toHaveLength(2);
    expect(body.checks.every((c) => c.ok)).toBe(true);
  });

  it('one check throws → 503 unhealthy with error captured', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [okCheck, failCheck],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    const body = getBody()!;
    expect(body.status).toBe('unhealthy');
    const failed = body.checks.find((c) => c.name === 'always-fail');
    expect(failed).toBeDefined();
    expect(failed!.ok).toBe(false);
    expect(failed!.error).toBe('boom');
  });

  it('one check times out → 503 unhealthy with timeout error', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [okCheck, slowCheck],
      timeoutMs: 50,
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    const body = getBody()!;
    expect(body.status).toBe('unhealthy');
    const timedOut = body.checks.find((c) => c.name === 'always-slow');
    expect(timedOut).toBeDefined();
    expect(timedOut!.ok).toBe(false);
    expect(timedOut!.error).toMatch(/timed out/i);
    expect(timedOut!.durationMs).toBeGreaterThanOrEqual(40);
  });

  it('all checks pass, one degraded → 200 degraded', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.1.2',
      checks: [okCheck, degradedCheck],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(200);
    const body = getBody()!;
    expect(body.status).toBe('degraded');
    const dg = body.checks.find((c) => c.name === 'always-degraded');
    expect(dg).toBeDefined();
    expect(dg!.ok).toBe(true);
    expect(dg!.degraded).toBe(true);
  });

  it('one failed, one degraded → 503 unhealthy (failure takes priority)', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.1.2',
      checks: [failCheck, degradedCheck],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    expect(getBody()!.status).toBe('unhealthy');
  });

  it('runs checks in parallel — both check functions start before any resolves', async () => {
    let startedCount = 0;
    const resolvers: Array<(r: HealthCheckResult) => void> = [];

    const makeDelayedCheck = (name: string): HealthCheck => ({
      name,
      check: () => {
        startedCount++;
        return new Promise<HealthCheckResult>((resolve) => { resolvers.push(resolve); });
      },
    });

    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [makeDelayedCheck('p1'), makeDelayedCheck('p2')],
    });
    const { res } = makeMockRes();
    const promise = handler({}, res);

    // Promise.all starts all checks synchronously before yielding. If the
    // implementation were sequential awaits, startedCount would be 1 here.
    expect(startedCount).toBe(2);

    for (const resolve of resolvers) resolve({ ok: true });
    await promise;
    expect(resolvers).toHaveLength(2);
  });

  it('uses durationMs from the check result when provided (passthrough, not wall-clock)', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'self-timed', check: async () => ({ ok: true, durationMs: 999 }) }],
    });
    const { res, getBody } = makeMockRes();
    await handler({}, res);
    expect(getBody()!.checks[0].durationMs).toBe(999);
  });

  it('degraded flag is suppressed in the report when check also returns ok: false', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'failed-degraded', check: async () => ({ ok: false, degraded: true }) }],
    });
    const { res, getBody } = makeMockRes();
    await handler({}, res);
    const report = getBody()!.checks[0];
    expect(report.ok).toBe(false);
    expect(report.degraded).toBeUndefined();
  });

  it('no checks → 200 healthy with empty checks array', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(200);
    const body = getBody()!;
    expect(body.status).toBe('healthy');
    expect(body.checks).toEqual([]);
  });

  it('details field from check result is propagated to the report', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'db', check: async () => ({ ok: true, details: { latencyMs: 5, host: 'db-1' } }) }],
    });
    const { res, getBody } = makeMockRes();
    await handler({}, res);
    expect(getBody()!.checks[0].details).toEqual({ latencyMs: 5, host: 'db-1' });
  });

  it('check returning ok:false (planned failure) → 503, details propagated, no error field', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'db', check: async () => ({ ok: false, details: { reason: 'connection refused' } }) }],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    const report = getBody()!.checks[0];
    expect(report.ok).toBe(false);
    expect(report.details).toEqual({ reason: 'connection refused' });
    expect(report.error).toBeUndefined();
  });

  it('check that throws a non-Error primitive is serialised via String()', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'cache', check: async () => { throw 'cache unavailable'; } }],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    const report = getBody()!.checks[0];
    expect(report.ok).toBe(false);
    expect(report.error).toBe('cache unavailable');
  });

  it('per-check timeoutMs overrides global when lower (check times out at per-check boundary)', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{
        name: 'slow-with-tight-limit',
        check: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 150)),
        timeoutMs: 40,   // per-check: 40ms (lower than global 5000ms)
      }],
      timeoutMs: 5000,   // global: would not time out within 150ms alone
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);   // timed out → unhealthy
    const timedOut = getBody()!.checks[0];
    expect(timedOut.ok).toBe(false);
    expect(timedOut.error).toMatch(/timed out/i);
    expect(timedOut.durationMs).toBeLessThan(150);  // did NOT wait the full 150ms
  });

  it('per-check timeoutMs overrides global when higher (check completes despite tight global)', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{
        name: 'slow-with-generous-limit',
        check: () => new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 80)),
        timeoutMs: 2000,  // per-check: 2000ms (higher than global 30ms)
      }],
      timeoutMs: 30,    // global: 30ms would time out if per-check not respected
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(200);   // per-check timeout used → completes at ~80ms
    expect(getBody()!.checks[0].ok).toBe(true);
  });

  it('body schema matches the documented shape', async () => {
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '1.2.3',
      checks: [okCheck],
    });
    const { res, getBody } = makeMockRes();
    await handler({}, res);
    const body = getBody()!;
    expect(Object.keys(body).sort()).toEqual(
      ['checks', 'service', 'status', 'timestamp', 'version'].sort(),
    );
    expect(body.service).toBe('test-svc');
    expect(body.version).toBe('1.2.3');
    expect(['healthy', 'degraded', 'unhealthy']).toContain(body.status);
    expect(Array.isArray(body.checks)).toBe(true);
    expect(typeof body.timestamp).toBe('string');
    // ISO-8601 round-trips through Date()
    expect(new Date(body.timestamp).toISOString()).toBe(body.timestamp);
    // Each check report has the required fields
    for (const c of body.checks) {
      expect(typeof c.name).toBe('string');
      expect(typeof c.ok).toBe('boolean');
      expect(typeof c.durationMs).toBe('number');
    }
  });

  it('check that throws synchronously (not via rejected Promise) → 503 unhealthy with error field', async () => {
    // Synchronous throw aborts array construction in Promise.race before the
    // timeout Promise is created, leaving timer === undefined. The finally
    // guard `if (timer) clearTimeout(timer)` handles this; this test pins that
    // the handler recovers cleanly rather than propagating the throw.
    const handler = makeHealthHandler({
      service: 'test-svc',
      version: '0.0.1',
      checks: [{ name: 'sync-fail', check: () => { throw new Error('sync failure'); } }],
    });
    const { res, getStatus, getBody } = makeMockRes();
    await handler({}, res);
    expect(getStatus()).toBe(503);
    const report = getBody()!.checks[0];
    expect(report.ok).toBe(false);
    expect(report.error).toMatch(/sync failure/);
  });

  describe('timeoutMs input validation (global)', () => {
    const baseOpts = { service: 'svc', version: '1.0.0', checks: [] as HealthCheck[] };

    it('throws when timeoutMs is NaN (setTimeout-coerce silent-bypass guard)', () => {
      expect(() => makeHealthHandler({ ...baseOpts, timeoutMs: NaN }))
        .toThrow(/timeoutMs.*finite/);
    });

    it('throws when timeoutMs is negative', () => {
      expect(() => makeHealthHandler({ ...baseOpts, timeoutMs: -1 }))
        .toThrow(/timeoutMs.*non-negative/);
    });

    it('throws when timeoutMs is Infinity', () => {
      expect(() => makeHealthHandler({ ...baseOpts, timeoutMs: Infinity }))
        .toThrow(/timeoutMs.*finite/);
    });

    it('throws when timeoutMs is -Infinity', () => {
      expect(() => makeHealthHandler({ ...baseOpts, timeoutMs: -Infinity }))
        .toThrow(/timeoutMs/);
    });

    it('throws when timeoutMs is a string (wrong type)', () => {
      expect(() => makeHealthHandler({
        ...baseOpts,
        timeoutMs: '5000' as unknown as number,
      })).toThrow(/timeoutMs/);
    });

    it('accepts timeoutMs=0 (boundary — guard allows zero, every check times out instantly with a clear "0ms" message)', () => {
      expect(() => makeHealthHandler({ ...baseOpts, timeoutMs: 0 })).not.toThrow();
    });

    it('omitting timeoutMs keeps default 5000 behaviour (non-breaking)', () => {
      expect(() => makeHealthHandler(baseOpts)).not.toThrow();
    });
  });

  describe('timeoutMs input validation (per-check override)', () => {
    const baseOpts = { service: 'svc', version: '1.0.0' };
    const check = (timeoutMs: unknown): HealthCheck => ({
      name: 'db',
      check: async () => ({ ok: true }),
      timeoutMs: timeoutMs as number,
    });

    it('throws when per-check timeoutMs is NaN', () => {
      expect(() => makeHealthHandler({ ...baseOpts, checks: [check(NaN)] }))
        .toThrow(/check 'db' timeoutMs.*finite/);
    });

    it('throws when per-check timeoutMs is negative', () => {
      expect(() => makeHealthHandler({ ...baseOpts, checks: [check(-1)] }))
        .toThrow(/check 'db' timeoutMs.*non-negative/);
    });

    it('throws when per-check timeoutMs is Infinity', () => {
      expect(() => makeHealthHandler({ ...baseOpts, checks: [check(Infinity)] }))
        .toThrow(/check 'db' timeoutMs.*finite/);
    });

    it('throws when per-check timeoutMs is a string', () => {
      expect(() => makeHealthHandler({ ...baseOpts, checks: [check('200')] }))
        .toThrow(/check 'db' timeoutMs/);
    });

    it('omitting per-check timeoutMs keeps global default (non-breaking)', () => {
      expect(() => makeHealthHandler({
        ...baseOpts,
        checks: [{ name: 'db', check: async () => ({ ok: true }) }],
      })).not.toThrow();
    });
  });
});

// ---------------------------------------------------------------------
// Real-HTTP integration — Node http adapter (no express dep needed)
// ---------------------------------------------------------------------

describe('makeHealthHandler — real HTTP integration', () => {
  it('serves correct status code + JSON body over a real TCP socket', async () => {
    const handler = makeHealthHandler({
      service: 'integration-test',
      version: '1.0.0',
      checks: [{ name: 'db', check: async () => ({ ok: true, details: { latencyMs: 1 } }) }],
    });

    await new Promise<void>((resolve, reject) => {
      const server = createServer((nodeReq, nodeRes) => {
        const req: MinimalRequest = { url: nodeReq.url, method: nodeReq.method };
        const res: MinimalResponse = {
          status(code: number) {
            nodeRes.statusCode = code;
            return res;
          },
          json(body: unknown) {
            nodeRes.setHeader('Content-Type', 'application/json');
            nodeRes.end(JSON.stringify(body));
          },
        };
        handler(req, res).catch(reject);
      });

      server.listen(0, '127.0.0.1', () => {
        const { port } = server.address() as AddressInfo;
        let raw = '';
        const clientReq = httpGet(
          `http://127.0.0.1:${port}/health`,
          (res: IncomingMessage) => {
            res.setEncoding('utf8');
            res.on('data', (chunk: string) => { raw += chunk; });
            res.on('end', () => {
              try {
                expect(res.statusCode).toBe(200);
                expect(res.headers['content-type']).toBe('application/json');
                const body = JSON.parse(raw) as HealthBody;
                expect(body.status).toBe('healthy');
                expect(body.service).toBe('integration-test');
                expect(body.version).toBe('1.0.0');
                expect(body.checks).toHaveLength(1);
                expect(body.checks[0].name).toBe('db');
                server.close();
                resolve();
              } catch (e) {
                server.close();
                reject(e);
              }
            });
          },
        );
        clientReq.on('error', (e: Error) => { server.close(); reject(e); });
      });
    });
  });
});
