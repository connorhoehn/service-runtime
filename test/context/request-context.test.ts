// test/context/request-context.test.ts

import {
  getCurrentRequestContext,
  runWithRequestContext,
  getCorrelationId,
  getUserId,
  requestContextMiddleware,
  withRequestContextRawHttp,
  RequestContext,
} from '../../src/context/request-context';
import { createLogger } from '../../src/observability-base';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeContext(partial?: Partial<RequestContext>): RequestContext {
  return {
    correlationId: 'test-correlation-id',
    startedAt: Date.now(),
    metadata: new Map(),
    ...partial,
  };
}

// ---------------------------------------------------------------------------
// Core API
// ---------------------------------------------------------------------------

describe('runWithRequestContext / getCurrentRequestContext', () => {
  it('context is visible inside the fn', async () => {
    const ctx = makeContext({ correlationId: 'abc-123' });
    await runWithRequestContext(ctx, async () => {
      expect(getCurrentRequestContext()).toBe(ctx);
    });
  });

  it('context is undefined outside any run', () => {
    expect(getCurrentRequestContext()).toBeUndefined();
  });

  it('context is undefined after the run completes', async () => {
    const ctx = makeContext();
    await runWithRequestContext(ctx, async () => {});
    expect(getCurrentRequestContext()).toBeUndefined();
  });

  it('returns the fn return value (sync)', () => {
    const ctx = makeContext();
    const result = runWithRequestContext(ctx, () => 42);
    expect(result).toBe(42);
  });

  it('returns the fn return value (async)', async () => {
    const ctx = makeContext();
    const result = await runWithRequestContext(ctx, async () => 'hello');
    expect(result).toBe('hello');
  });

  it('nested call: child sees the context from its own run', async () => {
    const outer = makeContext({ correlationId: 'outer' });
    const inner = makeContext({ correlationId: 'inner' });

    await runWithRequestContext(outer, async () => {
      expect(getCurrentRequestContext()?.correlationId).toBe('outer');

      await runWithRequestContext(inner, async () => {
        expect(getCurrentRequestContext()?.correlationId).toBe('inner');
      });

      // back to outer after nested run
      expect(getCurrentRequestContext()?.correlationId).toBe('outer');
    });
  });

  it('propagates errors thrown inside fn', async () => {
    const ctx = makeContext();
    await expect(
      runWithRequestContext(ctx, async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
  });
});

// ---------------------------------------------------------------------------
// Convenience accessors
// ---------------------------------------------------------------------------

describe('getCorrelationId / getUserId', () => {
  it('getCorrelationId returns correlationId inside context', async () => {
    await runWithRequestContext(makeContext({ correlationId: 'cid-42' }), async () => {
      expect(getCorrelationId()).toBe('cid-42');
    });
  });

  it('getCorrelationId returns undefined outside context', () => {
    expect(getCorrelationId()).toBeUndefined();
  });

  it('getUserId returns userId inside context', async () => {
    await runWithRequestContext(makeContext({ userId: 'user-99' }), async () => {
      expect(getUserId()).toBe('user-99');
    });
  });

  it('getUserId returns undefined when userId not set', async () => {
    await runWithRequestContext(makeContext(), async () => {
      expect(getUserId()).toBeUndefined();
    });
  });

  it('getUserId returns undefined outside context', () => {
    expect(getUserId()).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Express middleware
// ---------------------------------------------------------------------------

function makeMockReqRes(headers: Record<string, string> = {}) {
  const req = { headers };
  const responseHeaders: Record<string, string> = {};
  const res = {
    setHeader: jest.fn((k: string, v: string) => {
      responseHeaders[k] = v;
    }),
    responseHeaders,
  };
  return { req, res };
}

describe('requestContextMiddleware', () => {
  it('sets X-Correlation-ID response header from request header', () => {
    const { req, res } = makeMockReqRes({ 'x-correlation-id': 'req-cid' });
    let capturedId: string | undefined;

    const middleware = requestContextMiddleware();
    middleware(req, res, () => {
      capturedId = getCorrelationId();
    });

    expect(capturedId).toBe('req-cid');
    expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-ID', 'req-cid');
  });

  it('generates a correlationId when header is absent', () => {
    const { req, res } = makeMockReqRes();
    let capturedId: string | undefined;

    const middleware = requestContextMiddleware({
      generateId: () => 'generated-id',
    });
    middleware(req, res, () => {
      capturedId = getCorrelationId();
    });

    expect(capturedId).toBe('generated-id');
  });

  it('respects custom correlationHeader option', () => {
    const { req, res } = makeMockReqRes({ 'x-request-id': 'rid-77' });
    let capturedId: string | undefined;

    const middleware = requestContextMiddleware({ correlationHeader: 'x-request-id' });
    middleware(req, res, () => {
      capturedId = getCorrelationId();
    });

    expect(capturedId).toBe('rid-77');
    expect(res.setHeader).toHaveBeenCalledWith('x-request-id', 'rid-77');
  });

  it('context is available inside next() call', () => {
    const { req, res } = makeMockReqRes({ 'x-correlation-id': 'mid-test' });
    let ctx: RequestContext | undefined;

    requestContextMiddleware()(req, res, () => {
      ctx = getCurrentRequestContext();
    });

    expect(ctx).toBeDefined();
    expect(ctx!.correlationId).toBe('mid-test');
    expect(ctx!.metadata).toBeInstanceOf(Map);
    expect(typeof ctx!.startedAt).toBe('number');
  });
});

// ---------------------------------------------------------------------------
// Raw-http variant
// ---------------------------------------------------------------------------

function makeMockRawReqRes(headers: Record<string, string> = {}) {
  const req = { headers };
  const responseHeaders: Record<string, string> = {};
  const res = {
    setHeader: jest.fn((k: string, v: string) => {
      responseHeaders[k] = v;
    }),
    responseHeaders,
  };
  return { req, res };
}

describe('withRequestContextRawHttp', () => {
  it('injects correlationId from request header', async () => {
    const { req, res } = makeMockRawReqRes({ 'x-correlation-id': 'raw-cid' });
    let capturedId: string | undefined;

    const handler = withRequestContextRawHttp(async (_req, _res) => {
      capturedId = getCorrelationId();
    });

    await handler(req, res);
    expect(capturedId).toBe('raw-cid');
    expect(res.setHeader).toHaveBeenCalledWith('X-Correlation-ID', 'raw-cid');
  });

  it('generates correlationId when header is absent', async () => {
    const { req, res } = makeMockRawReqRes();
    let capturedId: string | undefined;

    const handler = withRequestContextRawHttp(
      async (_req, _res) => {
        capturedId = getCorrelationId();
      },
      { generateId: () => 'raw-generated' },
    );

    await handler(req, res);
    expect(capturedId).toBe('raw-generated');
  });

  it('respects custom correlationHeader option', async () => {
    const { req, res } = makeMockRawReqRes({ 'x-trace': 'trace-abc' });
    let capturedId: string | undefined;

    const handler = withRequestContextRawHttp(
      async (_req, _res) => {
        capturedId = getCorrelationId();
      },
      { correlationHeader: 'x-trace' },
    );

    await handler(req, res);
    expect(capturedId).toBe('trace-abc');
  });

  it('context is fully populated inside handler', async () => {
    const { req, res } = makeMockRawReqRes({ 'x-correlation-id': 'full-ctx' });
    let ctx: RequestContext | undefined;

    const handler = withRequestContextRawHttp(async (_req, _res) => {
      ctx = getCurrentRequestContext();
    });

    await handler(req, res);
    expect(ctx).toBeDefined();
    expect(ctx!.correlationId).toBe('full-ctx');
    expect(ctx!.metadata).toBeInstanceOf(Map);
    expect(typeof ctx!.startedAt).toBe('number');
  });

  it('propagates handler errors', async () => {
    const { req, res } = makeMockRawReqRes();

    const handler = withRequestContextRawHttp(async () => {
      throw new Error('raw-error');
    });

    await expect(handler(req, res)).rejects.toThrow('raw-error');
  });
});

// ---------------------------------------------------------------------------
// Logger autoEnrich integration
// ---------------------------------------------------------------------------

describe('createLogger autoEnrichFromContext', () => {
  it('does not enrich when autoEnrichFromContext is not set (default)', () => {
    // Just smoke-tests that a plain logger still works without context.
    const logger = createLogger({ service: 'test-plain' });
    expect(() => logger.info('plain log')).not.toThrow();
  });

  it('enriched logger calls log methods without throwing', async () => {
    const logger = createLogger({ service: 'test-enriched', autoEnrichFromContext: true });
    const ctx = makeContext({ correlationId: 'enrich-cid', userId: 'u-1' });

    await runWithRequestContext(ctx, async () => {
      // Should not throw even though we can't easily intercept pino output.
      expect(() => logger.info('enriched log')).not.toThrow();
      expect(() => logger.warn({ extra: 'data' }, 'enriched warn')).not.toThrow();
      expect(() => logger.error('enriched error')).not.toThrow();
      expect(() => logger.debug('enriched debug')).not.toThrow();
    });
  });

  it('enriched logger falls back gracefully when no context is active', () => {
    const logger = createLogger({ service: 'test-enriched', autoEnrichFromContext: true });
    // Outside any runWithRequestContext — should not throw.
    expect(() => logger.info('no context log')).not.toThrow();
  });

  it('child method is still accessible on enriched logger', () => {
    const logger = createLogger({ service: 'test-child', autoEnrichFromContext: true });
    expect(typeof logger.child).toBe('function');
  });

  it('level property is accessible on enriched logger', () => {
    const logger = createLogger({ service: 'test-level', level: 'warn', autoEnrichFromContext: true });
    expect(logger.level).toBe('warn');
  });
});
