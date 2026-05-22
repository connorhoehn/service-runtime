// test/lifecycle/graceful-shutdown.test.ts

import { createShutdownManager, drainHttpServer } from '../../src/lifecycle/graceful-shutdown';
import * as http from 'http';

const noopLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() };

describe('createShutdownManager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('runs hooks in reverse registration order', async () => {
    const order: string[] = [];
    const done = jest.fn();

    const sd = createShutdownManager({
      logger: noopLogger,
      onDone: done,
      bindSignals: false,
    });

    sd.register('first', () => { order.push('first'); });
    sd.register('second', () => { order.push('second'); });
    sd.register('third', () => { order.push('third'); });

    sd.trigger('test');
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setTimeout(r, 50));

    expect(order).toEqual(['third', 'second', 'first']);
    expect(done).toHaveBeenCalledWith(0);
  });

  it('is idempotent — second trigger is a no-op', async () => {
    const hook = jest.fn();
    const done = jest.fn();

    const sd = createShutdownManager({ logger: noopLogger, onDone: done, bindSignals: false });
    sd.register('hook', hook);

    sd.trigger();
    sd.trigger(); // second call should be ignored
    await new Promise((r) => setTimeout(r, 50));

    expect(hook).toHaveBeenCalledTimes(1);
  });

  it('continues draining after a hook error', async () => {
    const order: string[] = [];
    const done = jest.fn();

    const sd = createShutdownManager({
      logger: noopLogger,
      onDone: done,
      bindSignals: false,
    });

    sd.register('good', () => { order.push('good'); });
    sd.register('bad', async () => { throw new Error('hook failure'); });

    sd.trigger();
    await new Promise((r) => setTimeout(r, 100));

    expect(order).toContain('good');
    expect(noopLogger.error).toHaveBeenCalled();
    expect(done).toHaveBeenCalledWith(0);
  });

  it('exits with code 1 when overall budget is exceeded', async () => {
    const done = jest.fn();

    const sd = createShutdownManager({
      hookTimeoutMs: 200,
      budgetMs: 100, // tighter than hook timeout to force budget failure
      logger: noopLogger,
      onDone: done,
      bindSignals: false,
    });

    sd.register('slow', () => new Promise((r) => setTimeout(r, 300)));

    sd.trigger();
    await new Promise((r) => setTimeout(r, 300));

    expect(done).toHaveBeenCalledWith(1);
  });
});

describe('drainHttpServer', () => {
  it('resolves after server closes cleanly', async () => {
    const server = http.createServer((_req, res) => { res.end('ok'); });
    await new Promise<void>((r) => server.listen(0, r));

    await expect(drainHttpServer(server)).resolves.toBeUndefined();
  });
});
