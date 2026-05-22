// test/observability/span.test.ts

import { withSpan, createTracer, trace, context } from '../../src/observability/span';

describe('span re-exports', () => {
  it('withSpan is a function', () => {
    expect(typeof withSpan).toBe('function');
  });

  it('createTracer returns an OTel Tracer object', () => {
    const tracer = createTracer('test-service');
    expect(tracer).toBeDefined();
    expect(typeof tracer.startActiveSpan).toBe('function');
    expect(typeof tracer.startSpan).toBe('function');
  });

  it('trace and context are re-exported OTel API objects', () => {
    expect(trace).toBeDefined();
    expect(context).toBeDefined();
    expect(typeof trace.getTracer).toBe('function');
  });

  it('withSpan runs fn and returns its value (no-op tracer in tests)', async () => {
    const result = await withSpan('test.span', { key: 'value' }, async () => 42);
    expect(result).toBe(42);
  });

  it('withSpan propagates errors (no-op tracer in tests)', async () => {
    await expect(
      withSpan('test.error', {}, async () => { throw new Error('span-error'); }),
    ).rejects.toThrow('span-error');
  });
});
