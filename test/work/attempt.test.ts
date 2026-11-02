import { maintainAttempt } from '../../src/work';

describe('attempt ownership guard', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());
  const now = () => Date.now();

  test('serial renewals retain ownership and stop removes all timers', async () => {
    let concurrent = 0, maximum = 0;
    const renew = jest.fn(async () => { concurrent++; maximum = Math.max(maximum, concurrent); await Promise.resolve(); concurrent--; return true; });
    const guard = await maintainAttempt({ renew, leaseMs: 900, intervalMs: 100, now });
    await jest.advanceTimersByTimeAsync(1000);
    expect(maximum).toBe(1); expect(renew.mock.calls.length).toBeGreaterThan(5);
    expect(await guard.run(() => 42)).toBe(42);
    guard.stop(); expect(guard.signal.aborted).toBe(true); expect(jest.getTimerCount()).toBe(0);
    await expect(guard.run(() => 0)).rejects.toThrow('stopped');
  });

  test('a hanging initial renewal is fenced by the deadline and a late success cannot rearm it', async () => {
    let finish: (value: boolean) => void = () => undefined;
    const pending = maintainAttempt({ renew: () => new Promise(resolve => { finish = resolve; }), leaseMs: 300, intervalMs: 50, now });
    const rejected = expect(pending).rejects.toThrow('deadline');
    await jest.advanceTimersByTimeAsync(301); await rejected;
    finish(true); await Promise.resolve();
    expect(jest.getTimerCount()).toBe(0);
  });

  test('revocation aborts pending work and observes its eventual rejection', async () => {
    let held = true;
    const guard = await maintainAttempt({ renew: async () => held, leaseMs: 900, intervalMs: 100, now });
    let fail: (error: Error) => void = () => undefined;
    const running = guard.run(() => new Promise((_resolve, reject) => { fail = reject; }));
    const rejected = expect(running).rejects.toThrow('rejected');
    await Promise.resolve(); held = false;
    await jest.advanceTimersByTimeAsync(100); await rejected;
    fail(new Error('late IO')); await Promise.resolve();
    expect(() => guard.assertLive()).toThrow(); expect(jest.getTimerCount()).toBe(0);
  });

  test('an external abort interrupts renewal and synchronous work failure is observed', async () => {
    const external = new AbortController();
    const guard = await maintainAttempt({ renew: async () => true, leaseMs: 900, signal: external.signal, now });
    await expect(guard.run(() => { throw new Error('synchronous'); })).rejects.toThrow('synchronous');
    external.abort(new Error('shutdown')); expect(guard.signal.aborted).toBe(true);
    expect(() => guard.assertLive()).toThrow('shutdown'); expect(jest.getTimerCount()).toBe(0);
  });

  test('slow successful renewals do not extend ownership beyond their send time', async () => {
    let calls = 0;
    const guard = await maintainAttempt({ renew: () => ++calls === 1 ? Promise.resolve(true) : new Promise(resolve => setTimeout(() => resolve(true), 600)), leaseMs: 300, intervalMs: 100, now });
    await jest.advanceTimersByTimeAsync(301);
    expect(guard.signal.aborted).toBe(true); expect(() => guard.assertLive()).toThrow('deadline');
    await jest.advanceTimersByTimeAsync(1000); expect(calls).toBe(2);
  });
  test('an accepted delayed renewal expires from send time, not acknowledgment time', async () => {
    let calls = 0;
    const guard = await maintainAttempt({ renew: () => {
      calls++;
      if (calls === 1) return Promise.resolve(true);
      if (calls === 2) return new Promise(resolve => setTimeout(() => resolve(true), 100));
      return new Promise(() => undefined);
    }, leaseMs: 300, intervalMs: 100, now });
    await jest.advanceTimersByTimeAsync(399);
    expect(guard.signal.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    expect(guard.signal.aborted).toBe(true); expect(jest.getTimerCount()).toBe(0);
  });
  test('external cancellation interrupts a pending initial renewal', async () => {
    const external = new AbortController();
    let captured: AbortSignal | undefined;
    const pending = maintainAttempt({ renew: async signal => { captured = signal; return new Promise(() => undefined); }, leaseMs: 300, now, signal: external.signal });
    const rejected = expect(pending).rejects.toThrow('caller stopped');
    await Promise.resolve(); await Promise.resolve(); external.abort(new Error('caller stopped'));
    await rejected; expect(captured?.aborted).toBe(true); expect(jest.getTimerCount()).toBe(0);
  });

  test.each([0, -1, NaN, Infinity])('rejects invalid lease %s', async leaseMs => {
    await expect(maintainAttempt({ renew: async () => true, leaseMs })).rejects.toThrow('lease');
  });
  test('already-aborted input never calls renewal or leaves a watchdog', async () => {
    const external = new AbortController(); external.abort(new Error('already stopped'));
    const renew = jest.fn(async () => true);
    await expect(maintainAttempt({ renew, leaseMs: 300, signal: external.signal, now })).rejects.toThrow('already stopped');
    expect(renew).not.toHaveBeenCalled(); expect(jest.getTimerCount()).toBe(0);
  });
});
