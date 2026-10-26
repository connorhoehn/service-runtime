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

  it('continues draining after a hook error and reports failure', async () => {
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
    expect(done).toHaveBeenCalledWith(1);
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

  it('clears library timers when a custom onDone returns', async () => {
    jest.useFakeTimers();
    try {
      const done = jest.fn();
      const manager = createShutdownManager({ onDone: done, logger: noopLogger, bindSignals: false });
      manager.register('closed', async () => {});
      manager.trigger();
      await jest.advanceTimersByTimeAsync(0);
      expect(done).toHaveBeenCalledWith(0);
      expect(jest.getTimerCount()).toBe(0);
    } finally { jest.useRealTimers(); }
  });

  it('does not start later hooks after the budget, even if the wall clock stops advancing', async () => {
    jest.useFakeTimers();
    const wallClock = jest.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const done = jest.fn();
      const late = jest.fn();
      const manager = createShutdownManager({ onDone: done, logger: noopLogger, bindSignals: false, budgetMs: 20, hookTimeoutMs: 100 });
      manager.register('too late', late);
      manager.register('never resolves', () => new Promise<void>(() => {}));
      manager.trigger();
      await jest.advanceTimersByTimeAsync(200);
      expect(done).toHaveBeenCalledTimes(1);
      expect(done).toHaveBeenCalledWith(1);
      expect(late).not.toHaveBeenCalled();
      expect(jest.getTimerCount()).toBe(0);
    } finally { wallClock.mockRestore(); jest.useRealTimers(); }
  });

  it('does not invoke a throwing onDone twice', async () => {
    const done = jest.fn(() => { throw new Error('caller failure'); });
    const manager = createShutdownManager({ onDone: done, logger: noopLogger, bindSignals: false });
    manager.trigger();
    await new Promise(resolve => setImmediate(resolve));
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('drainHttpServer', () => {
  it('closes an active keep-alive connection once its response finishes', async () => {
    let response!: http.ServerResponse;
    let received!: () => void;
    const arrived = new Promise<void>(resolve => { received = resolve; });
    const server = http.createServer((_request, res) => {
      response = res;
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.write('accepted ');
      received();
    });
    server.keepAliveTimeout = 10000;
    const agent = new http.Agent({ keepAlive: true });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address() as { port: number };
    const body = new Promise<string>((resolve, reject) => {
      http.get({ host: '127.0.0.1', port: address.port, agent }, incoming => {
        let data = '';
        incoming.on('data', chunk => { data += String(chunk); });
        incoming.on('end', () => resolve(data));
        incoming.on('error', reject);
      }).on('error', reject);
    });
    try {
      await arrived;
      const drained = drainHttpServer(server, 500);
      response.end('complete');
      await expect(body).resolves.toBe('accepted complete');
      await expect(drained).resolves.toBeUndefined();
    } finally {
      agent.destroy();
      server.closeAllConnections();
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });

  it('resolves after server closes cleanly', async () => {
    const server = http.createServer((_req, res) => { res.end('ok'); });
    await new Promise<void>((r) => server.listen(0, r));

    await expect(drainHttpServer(server)).resolves.toBeUndefined();
  });
});
