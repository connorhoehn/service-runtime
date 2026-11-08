import { EventEmitter } from 'node:events';
import { spawn as spawnProcess } from 'node:child_process';
import { superviseWorker, SpawnContext, WorkerHandle, ExitInfo } from '../../src/work';
import { createShutdownManager } from '../../src/lifecycle/graceful-shutdown';

class FakeChild extends EventEmitter implements WorkerHandle {
  static nextPid = 1000;
  readonly pid = FakeChild.nextPid++;
  readonly signals: string[] = [];
  constructor(private readonly obeysTerm = true) { super(); }
  kill(signal: NodeJS.Signals | number = 'SIGTERM') {
    this.signals.push(String(signal));
    if (signal === 'SIGKILL' || this.obeysTerm) void Promise.resolve().then(() => this.emit('exit', null, String(signal)));
    return true;
  }
  crash(code = 1) { this.emit('exit', code, null); }
}

const fakes = (opts: { obeysTerm?: boolean } = {}) => {
  const children: FakeChild[] = [];
  const contexts: SpawnContext[] = [];
  const spawn = jest.fn((ctx: SpawnContext) => {
    contexts.push(ctx);
    const child = new FakeChild(opts.obeysTerm ?? true);
    children.push(child);
    return child;
  });
  return { children, contexts, spawn };
};

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('superviseWorker', () => {
  test('start spawns one child with the generation credential, fence and id in env', async () => {
    const { spawn, contexts } = fakes();
    const sup = superviseWorker({ spawn, workerId: 'w1' });
    const status = await sup.start();
    expect(spawn).toHaveBeenCalledTimes(1);
    expect(status).toMatchObject({ workerId: 'w1', state: 'running', generation: 1, restarts: 0, alive: true });
    expect(status.pid).toEqual(expect.any(Number));
    const ctx = contexts[0];
    expect(ctx.env).toEqual({ WORKER_ID: 'w1', WORKER_CREDENTIAL: ctx.credential, WORKER_FENCE: ctx.fence });
    expect(sup.verifyCredential(ctx.credential)).toBe(true);
    expect(sup.verifyCredential(ctx.credential + 'x')).toBe(false);
    expect(sup.verifyCredential(undefined)).toBe(false);
    expect(sup.isCurrentFence(ctx.fence)).toBe(true);
    await sup.start();
    expect(spawn).toHaveBeenCalledTimes(1);
    await sup.stop();
  });

  test('a short secret and a bad restart budget are refused', () => {
    expect(() => superviseWorker({ spawn: jest.fn(), credential: { secret: 'short' } })).toThrow('32 bytes');
    expect(() => superviseWorker({ spawn: jest.fn(), restart: { max: -1 } })).toThrow('max');
  });

  describe('with fake timers', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test('a restart rotates the credential and the fence; the dead generation is refused', async () => {
      const { spawn, contexts, children } = fakes();
      const sup = superviseWorker({ spawn, credential: { env: 'MY_CRED', secret: 'x'.repeat(32) }, fence: { env: 'MY_FENCE' }, restart: { backoffMs: 100, max: 3 } });
      await sup.start();
      const first = contexts[0];
      const attemptFence = sup.fenceFor('attempt-1');
      expect(sup.isCurrentFence(attemptFence, 'attempt-1')).toBe(true);
      expect(sup.isCurrentFence(attemptFence, 'attempt-2')).toBe(false);
      children[0].crash(1);
      await flush();
      expect(sup.verifyCredential(first.credential)).toBe(false);
      expect(sup.isCurrentFence(first.fence)).toBe(false);
      expect(() => sup.fenceFor('attempt-1')).toThrow();
      await jest.advanceTimersByTimeAsync(100);
      const second = contexts[1];
      expect(second.env.MY_CRED).toBe(second.credential);
      expect(second.env.MY_FENCE).toBe(second.fence);
      expect(second.generation).toBe(2);
      expect(second.credential).not.toBe(first.credential);
      expect(second.sessionId).not.toBe(first.sessionId);
      expect(sup.verifyCredential(first.credential)).toBe(false);
      expect(sup.verifyCredential(second.credential)).toBe(true);
      expect(sup.isCurrentFence(first.fence)).toBe(false);
      expect(sup.isCurrentFence(second.fence)).toBe(true);
      expect(sup.isCurrentFence(attemptFence, 'attempt-1')).toBe(false);
      expect(sup.status()).toMatchObject({ generation: 2, restarts: 1, state: 'running' });
      await sup.stop();
    });

    test('restarts back off exponentially, capped, then give up after max', async () => {
      const { spawn, children } = fakes();
      const exits: ExitInfo[] = [];
      const delays: number[] = [];
      const sup = superviseWorker({ spawn, restart: { backoffMs: 100, maxBackoffMs: 300, max: 3 }, onExit: info => { exits.push(info); } });
      sup.on('restart', e => delays.push(e.delayMs));
      const gaveUp = jest.fn();
      sup.on('gave-up', gaveUp);
      await sup.start();

      children[0].crash(); await flush();
      await jest.advanceTimersByTimeAsync(99);
      expect(spawn).toHaveBeenCalledTimes(1);
      expect(sup.status().state).toBe('backoff');
      await jest.advanceTimersByTimeAsync(1);
      expect(spawn).toHaveBeenCalledTimes(2);

      children[1].emit('exit', null, 'SIGSEGV'); await flush();
      await jest.advanceTimersByTimeAsync(199);
      expect(spawn).toHaveBeenCalledTimes(2);
      await jest.advanceTimersByTimeAsync(1);
      expect(spawn).toHaveBeenCalledTimes(3);

      children[2].crash(); await flush();
      await jest.advanceTimersByTimeAsync(300);
      expect(spawn).toHaveBeenCalledTimes(4);

      children[3].crash(); await flush();
      await jest.advanceTimersByTimeAsync(10_000);
      expect(spawn).toHaveBeenCalledTimes(4);
      expect(delays).toEqual([100, 200, 300]);
      expect(exits.map(e => e.reason)).toEqual(['crashed', 'crashed', 'crashed', 'gave-up']);
      expect(gaveUp).toHaveBeenCalledWith(expect.objectContaining({ reason: 'gave-up', generation: 4, restarts: 3 }));
      expect(sup.status()).toMatchObject({ state: 'gave-up', restarts: 3, alive: false, pid: null });
      expect(jest.getTimerCount()).toBe(0);

      // start() after giving up begins a fresh run with a fresh budget.
      await sup.start();
      expect(sup.status()).toMatchObject({ state: 'running', generation: 5, restarts: 0 });
      await sup.stop();
    });

    test('a spawn that throws counts as a crash and is retried', async () => {
      let calls = 0;
      const faults = jest.fn();
      const sup = superviseWorker({
        spawn: () => { if (++calls === 1) throw new Error('ENOENT'); return new FakeChild(); },
        restart: { backoffMs: 50, max: 1 },
      });
      sup.on('fault', faults);
      await sup.start();
      expect(faults).toHaveBeenCalledWith(expect.objectContaining({ stage: 'spawn' }));
      expect(sup.status()).toMatchObject({ state: 'backoff', lastExit: expect.objectContaining({ reason: 'crashed' }) });
      await jest.advanceTimersByTimeAsync(50);
      expect(sup.status()).toMatchObject({ state: 'running', generation: 2, alive: true });
      await sup.stop();
    });

    test('a long-lived child resets the restart count when resetAfterMs is set', async () => {
      const { spawn, children } = fakes();
      const sup = superviseWorker({ spawn, restart: { backoffMs: 10, max: 1, resetAfterMs: 1000 }, now: () => Date.now() });
      await sup.start();
      children[0].crash(); await flush();
      await jest.advanceTimersByTimeAsync(10);
      await jest.advanceTimersByTimeAsync(1000);
      children[1].crash(); await flush();
      expect(sup.status().lastExit?.reason).toBe('crashed');
      await jest.advanceTimersByTimeAsync(10);
      expect(spawn).toHaveBeenCalledTimes(3);
      await sup.stop();
    });

    test('a clean exit (code 0) is reported and not restarted', async () => {
      const { spawn, children } = fakes();
      const onExit = jest.fn();
      const sup = superviseWorker({ spawn, onExit, restart: { backoffMs: 10, max: 5 } });
      await sup.start();
      children[0].crash(0); await flush();
      await jest.advanceTimersByTimeAsync(1000);
      expect(spawn).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ reason: 'exited', code: 0 }));
      expect(sup.status().state).toBe('exited');
    });

    test('stop sends SIGTERM, waits the grace period, then SIGKILL; never restarts', async () => {
      const { spawn, children } = fakes({ obeysTerm: false });
      const onExit = jest.fn();
      const sup = superviseWorker({ spawn, onExit, graceMs: 2000, restart: { backoffMs: 10, max: 5 } });
      await sup.start();
      let done = false;
      const stopped = sup.stop().then(() => { done = true; });
      expect(children[0].signals).toEqual(['SIGTERM']);
      expect(sup.status().state).toBe('stopping');
      expect(sup.verifyCredential('anything')).toBe(false);
      await expect(sup.start()).rejects.toThrow('stopping');
      await jest.advanceTimersByTimeAsync(1999);
      expect(children[0].signals).toEqual(['SIGTERM']);
      expect(done).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(children[0].signals).toEqual(['SIGTERM', 'SIGKILL']);
      await jest.advanceTimersByTimeAsync(0);
      await stopped;
      expect(onExit).toHaveBeenCalledTimes(1);
      expect(onExit).toHaveBeenCalledWith(expect.objectContaining({ reason: 'stopped', signal: 'SIGKILL' }));
      await jest.advanceTimersByTimeAsync(10_000);
      expect(spawn).toHaveBeenCalledTimes(1);
      expect(sup.status()).toMatchObject({ state: 'stopped', alive: false });
      expect(jest.getTimerCount()).toBe(0);
    });

    test('a child that obeys SIGTERM is not SIGKILLed and stop cancels a pending restart', async () => {
      const { spawn, children } = fakes();
      const sup = superviseWorker({ spawn, restart: { backoffMs: 500, max: 5 } });
      await sup.start();
      await sup.stop();
      expect(children[0].signals).toEqual(['SIGTERM']);
      await sup.start();
      children[1].crash(); await flush();
      expect(sup.status().state).toBe('backoff');
      await sup.stop();
      await jest.advanceTimersByTimeAsync(5000);
      expect(spawn).toHaveBeenCalledTimes(2);
      expect(sup.status().state).toBe('stopped');
    });

    test('drains through createShutdownManager', async () => {
      const { spawn, children } = fakes({ obeysTerm: false });
      const onDone = jest.fn();
      const sd = createShutdownManager({ bindSignals: false, onDone, logger: { info: () => undefined, warn: () => undefined, error: () => undefined } });
      const sup = superviseWorker({ spawn, shutdown: sd, name: 'local-worker', graceMs: 1000 });
      await sup.start();
      sd.trigger('SIGTERM');
      await flush();
      expect(children[0].signals).toEqual(['SIGTERM']);
      await jest.advanceTimersByTimeAsync(1000);
      await jest.advanceTimersByTimeAsync(0);
      expect(children[0].signals).toEqual(['SIGTERM', 'SIGKILL']);
      expect(onDone).toHaveBeenCalledWith(0);
      expect(sup.status().state).toBe('stopped');
    });

    test('drains when an AbortSignal fires', async () => {
      const { spawn, children } = fakes();
      const controller = new AbortController();
      const sup = superviseWorker({ spawn, shutdown: controller.signal });
      const stopped = new Promise(resolve => sup.on('stopped', resolve));
      await sup.start();
      controller.abort();
      await jest.advanceTimersByTimeAsync(0);
      await stopped;
      expect(children[0].signals).toEqual(['SIGTERM']);
      await expect(sup.start()).rejects.toThrow('shut down');
    });

    test('onExit runs before the restart is scheduled and its failure does not stop supervision', async () => {
      const { spawn, children } = fakes();
      const order: string[] = [];
      const sup = superviseWorker({
        spawn: (ctx) => { order.push(`spawn:${ctx.generation}`); return spawn(ctx); },
        restart: { backoffMs: 0, max: 1 },
        onExit: async info => { order.push(`exit:${info.generation}`); throw new Error('ledger down'); },
      });
      const faults = jest.fn();
      sup.on('fault', faults);
      await sup.start();
      children[0].crash(); await flush();
      await jest.advanceTimersByTimeAsync(0);
      expect(order).toEqual(['spawn:1', 'exit:1', 'spawn:2']);
      expect(faults).toHaveBeenCalledWith(expect.objectContaining({ stage: 'onExit' }));
      await sup.stop();
    });

    test('a late exit from an already-handled child is ignored', async () => {
      const { spawn, children } = fakes();
      const onExit = jest.fn();
      const sup = superviseWorker({ spawn, onExit, restart: { backoffMs: 10, max: 5 } });
      await sup.start();
      children[0].emit('error', new Error('spawn EACCES'));
      children[0].crash(1);
      await flush();
      expect(onExit).toHaveBeenCalledTimes(1);
      await sup.stop();
    });
  });

  test('supervises a real child process: SIGKILL after the grace period', async () => {
    const sup = superviseWorker({
      spawn: ctx => spawnProcess(process.execPath, ['-e', "process.on('SIGTERM',()=>{});console.log(process.env.WORKER_CREDENTIAL);setInterval(()=>{},1000)"], {
        env: { ...process.env, ...ctx.env }, stdio: ['ignore', 'pipe', 'ignore'],
      }),
      graceMs: 200,
    });
    const exits: ExitInfo[] = [];
    sup.on('exit', e => exits.push(e));
    const { pid } = await sup.start();
    expect(pid).toEqual(expect.any(Number));
    await new Promise(resolve => setTimeout(resolve, 300));
    await sup.stop();
    expect(exits).toEqual([expect.objectContaining({ reason: 'stopped', signal: 'SIGKILL' })]);
  });
});
