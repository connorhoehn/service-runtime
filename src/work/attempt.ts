import { performance } from 'node:perf_hooks';

export interface AttemptGuard {
  readonly signal: AbortSignal;
  assertLive(): void;
  run<T>(work: (signal: AbortSignal) => Promise<T> | T): Promise<T>;
  stop(reason?: Error): void;
}

export interface AttemptOptions {
  renew: (signal: AbortSignal) => Promise<boolean>;
  leaseMs: number;
  intervalMs?: number;
  signal?: AbortSignal;
  /** Monotonic milliseconds; wall-clock changes must not extend ownership. */
  now?: () => number;
}

/** The store's fence remains authoritative. A late or unconfirmed renewal
 * aborts local work, including while transport is hanging. */
export async function maintainAttempt(options: AttemptOptions): Promise<AttemptGuard> {
  const { renew, leaseMs, signal, now = () => performance.now() } = options;
  const intervalMs = options.intervalMs ?? Math.min(10_000, leaseMs / 3);
  if (!Number.isFinite(leaseMs) || leaseMs <= 0 || !Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs >= leaseMs) {
    throw new Error('Attempt lease and renewal interval must be positive, with interval below lease');
  }
  const controller = new AbortController();
  let deadline = now() + leaseMs;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const clear = () => { clearTimeout(timer); clearTimeout(watchdog); };
  const lose = (reason: unknown) => {
    if (controller.signal.aborted) return;
    clear();
    controller.abort(reason instanceof Error ? reason : new Error('Attempt lost ownership'));
    signal?.removeEventListener('abort', externalAbort);
  };
  const externalAbort = () => lose(signal?.reason);
  if (signal?.aborted) lose(signal.reason);
  else signal?.addEventListener('abort', externalAbort, { once: true });
  const assertLive = () => {
    if (!stopped && now() >= deadline) lose(new Error('Attempt heartbeat deadline elapsed'));
    controller.signal.throwIfAborted();
    if (stopped) throw new Error('Attempt stopped');
  };
  const run = <T>(work: (signal: AbortSignal) => Promise<T> | T): Promise<T> => new Promise((resolve, reject) => {
    assertLive();
    const abort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', abort, { once: true });
    // Observe late rejection even after fencing; never leave abandoned IO unhandled.
    void Promise.resolve().then(() => { assertLive(); return work(controller.signal); }).then(value => {
      assertLive(); resolve(value);
    }).catch(reject).finally(() => controller.signal.removeEventListener('abort', abort));
    if (controller.signal.aborted) abort();
  });
  const armDeadline = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => lose(new Error('Attempt heartbeat deadline elapsed')), Math.max(1, deadline - now()));
    watchdog.unref?.();
  };
  const tick = async () => {
    const sentAt = now();
    try {
      assertLive();
      const held = await run(renew);
      assertLive();
      if (!held || now() >= sentAt + leaseMs) throw new Error('Attempt renewal was rejected or late');
      deadline = sentAt + leaseMs;
      armDeadline();
      timer = setTimeout(() => { void tick(); }, intervalMs);
      timer.unref?.();
    } catch (error) { lose(error); }
  };
  assertLive();
  armDeadline();
  await tick();
  assertLive();
  return {
    signal: controller.signal, assertLive, run,
    stop(reason = new Error('Attempt stopped')) {
      if (stopped) return;
      stopped = true; lose(reason);
    },
  };
}
