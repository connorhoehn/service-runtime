import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { performance } from 'node:perf_hooks';

/** The part of a child process the supervisor needs. `child_process.spawn`'s
 * return value fits; tests pass fakes. */
export interface WorkerHandle {
  readonly pid?: number;
  on(event: 'exit', listener: (code: number | null, signal: string | null) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  kill(signal?: NodeJS.Signals | number): unknown;
}

/** What `spawn` receives for one generation. Pass `env` to the child (merge it
 * into `process.env`) or hand the fields over as arguments. */
export interface SpawnContext {
  /** Stable for the supervisor's lifetime. */
  readonly workerId: string;
  /** 1 for the first child, +1 on every start or restart. */
  readonly generation: number;
  /** Random per generation. */
  readonly sessionId: string;
  /** This generation's credential; `verifyCredential` refuses every other. */
  readonly credential: string;
  /** This generation's fence token; `isCurrentFence` refuses every other. */
  readonly fence: string;
  /** `{ [credential.env]: credential, [fence.env]: fence, [workerIdEnv]: workerId }`. */
  readonly env: Readonly<Record<string, string>>;
}

export type SupervisorState = 'idle' | 'running' | 'backoff' | 'stopping' | 'stopped' | 'exited' | 'gave-up';

export type ExitReason =
  /** Failed (non-zero code, signal or spawn error) and a restart is scheduled. */
  | 'crashed'
  /** Failed with no restarts left. */
  | 'gave-up'
  /** Ended by `stop()` or shutdown. Never restarted. */
  | 'stopped'
  /** Exited with code 0 on its own. Not restarted; `start()` brings it back. */
  | 'exited';

export interface ExitInfo {
  readonly reason: ExitReason;
  readonly workerId: string;
  readonly generation: number;
  readonly sessionId: string;
  readonly code: number | null;
  readonly signal: string | null;
  readonly error?: Error;
  readonly restarts: number;
}

export interface SupervisorStatus {
  readonly workerId: string;
  readonly state: SupervisorState;
  /** 0 before the first spawn. */
  readonly generation: number;
  readonly sessionId: string | null;
  readonly pid: number | null;
  /** Restarts since `start()` (or since the last stable run, see `resetAfterMs`). */
  readonly restarts: number;
  readonly alive: boolean;
  readonly lastExit: ExitInfo | null;
}

export interface SupervisorEvents {
  spawn: { workerId: string; generation: number; sessionId: string; pid: number | null };
  exit: ExitInfo;
  restart: { workerId: string; generation: number; attempt: number; delayMs: number };
  'gave-up': ExitInfo;
  stopped: { workerId: string; generation: number };
  /** `spawn` threw or `onExit` rejected. */
  fault: { workerId: string; generation: number; stage: 'spawn' | 'onExit'; error: Error };
}

export interface ShutdownRegistrar {
  register(name: string, fn: () => Promise<void> | void): void;
}

export interface SuperviseWorkerOptions {
  /** Start one child. May return a promise; throwing counts as a crash. */
  spawn: (ctx: SpawnContext) => WorkerHandle | Promise<WorkerHandle>;
  /** Per-generation HMAC credential. */
  credential?: {
    /** HMAC key. Default: 32 random bytes per supervisor. */
    secret?: string | Buffer;
    /** Env var that carries the credential. Default `WORKER_CREDENTIAL`. */
    env?: string;
  };
  fence?: {
    /** Env var that carries the fence token. Default `WORKER_FENCE`. */
    env?: string;
  };
  restart?: {
    /** First retry delay; doubles on each consecutive restart. Default 1000. */
    backoffMs?: number;
    /** Ceiling on one delay. Default 30 000. */
    maxBackoffMs?: number;
    /** Restarts allowed before giving up. Default 5; 0 never restarts. */
    max?: number;
    /** A child that lived this long resets the restart count. Default: never. */
    resetAfterMs?: number;
  };
  /** Called after every child exit, before any restart is scheduled. */
  onExit?: (info: ExitInfo) => Promise<void> | void;
  /** A `createShutdownManager()` (the supervisor registers `stop`) or an
   * AbortSignal whose abort calls `stop`. */
  shutdown?: ShutdownRegistrar | AbortSignal;
  /** Shutdown hook name. Default `worker:<workerId>`. */
  name?: string;
  /** SIGTERM to SIGKILL grace on stop. Default 5000; keep it below the
   * shutdown manager's per-hook timeout (10 000). */
  graceMs?: number;
  /** Env var that carries the worker id. Default `WORKER_ID`. */
  workerIdEnv?: string;
  workerId?: string;
  /** Monotonic milliseconds. */
  now?: () => number;
}

export interface WorkerSupervisor {
  readonly workerId: string;
  /** Spawn if no child is running. Idempotent while running or backing off. */
  start(): Promise<SupervisorStatus>;
  /** SIGTERM, wait `graceMs`, SIGKILL; resolves once the child has exited.
   * Cancels a pending restart. Never restarts. */
  stop(options?: { graceMs?: number }): Promise<void>;
  status(): SupervisorStatus;
  /** True only for the running generation's credential while its child is alive. */
  verifyCredential(token: unknown): boolean;
  /** True only for the running generation's fence token, or for
   * `fenceFor(scope)` of the running generation when `scope` is given. */
  isCurrentFence(token: unknown, scope?: string): boolean;
  /** A scoped fence (e.g. per attempt id) bound to the running generation:
   * HMAC(credential, `${sessionId}:${scope}`). Throws when no child is alive. */
  fenceFor(scope: string): string;
  on<E extends keyof SupervisorEvents>(event: E, listener: (payload: SupervisorEvents[E]) => void): () => void;
}

const same = (a: unknown, b: string | null): boolean =>
  typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
  timingSafeEqual(Buffer.from(a), Buffer.from(b));

const asError = (e: unknown): Error => (e instanceof Error ? e : new Error(String(e)));

interface Generation {
  n: number;
  sessionId: string;
  credential: string;
  fence: string;
  child: WorkerHandle | null;
  alive: boolean;
  startedAt: number;
  exited: Promise<void>;
  markExited: () => void;
}

/**
 * Keep one worker child process alive. Each generation gets a fresh HMAC
 * credential and fence token, so a message from a dead generation is refused.
 * Failures restart with exponential backoff up to `restart.max`, then
 * `onExit({ reason: 'gave-up' })`. `stop()` and shutdown drain with SIGTERM,
 * a grace period, then SIGKILL.
 */
export function superviseWorker(options: SuperviseWorkerOptions): WorkerSupervisor {
  const workerId = options.workerId ?? randomUUID();
  const secret = options.credential?.secret ?? randomBytes(32);
  const credentialEnv = options.credential?.env ?? 'WORKER_CREDENTIAL';
  const fenceEnv = options.fence?.env ?? 'WORKER_FENCE';
  const workerIdEnv = options.workerIdEnv ?? 'WORKER_ID';
  const backoffMs = options.restart?.backoffMs ?? 1000;
  const maxBackoffMs = options.restart?.maxBackoffMs ?? 30_000;
  const max = options.restart?.max ?? 5;
  const resetAfterMs = options.restart?.resetAfterMs;
  const defaultGraceMs = options.graceMs ?? 5000;
  const now = options.now ?? (() => performance.now());
  if (typeof options.spawn !== 'function') throw new Error('superviseWorker needs a spawn function');
  if (Buffer.byteLength(secret) < 32) throw new Error('Worker credential secret must be at least 32 bytes');
  for (const [label, value] of [['backoffMs', backoffMs], ['maxBackoffMs', maxBackoffMs], ['max', max], ['graceMs', defaultGraceMs]] as const) {
    if (!Number.isFinite(value) || value < 0) throw new Error(`superviseWorker ${label} must be a non-negative number`);
  }
  if (!Number.isInteger(max)) throw new Error('superviseWorker restart.max must be an integer');

  const listeners = new Map<keyof SupervisorEvents, Set<(payload: never) => void>>();
  const emit = <E extends keyof SupervisorEvents>(event: E, payload: SupervisorEvents[E]) => {
    for (const fn of [...(listeners.get(event) ?? [])]) {
      try { (fn as (p: SupervisorEvents[E]) => void)(payload); } catch { /* a listener cannot break supervision */ }
    }
  };

  let state: SupervisorState = 'idle';
  let generation = 0;
  let restarts = 0;
  let current: Generation | null = null;
  let lastExit: ExitInfo | null = null;
  let backoffTimer: ReturnType<typeof setTimeout> | undefined;
  let stopping: Promise<void> | null = null;

  const issueCredential = (n: number, sessionId: string): string => {
    const nonce = randomBytes(16).toString('hex');
    const mac = createHmac('sha256', secret).update(`${workerId}:${n}:${sessionId}:${nonce}`).digest('hex');
    return `${n}.${nonce}.${mac}`;
  };

  const launch = async (): Promise<void> => {
    const n = ++generation;
    const sessionId = randomUUID();
    let markExited: () => void = () => undefined;
    const gen: Generation = {
      n, sessionId,
      credential: issueCredential(n, sessionId),
      fence: `${n}.${randomBytes(16).toString('hex')}`,
      child: null, alive: false, startedAt: now(),
      exited: new Promise<void>(resolve => { markExited = resolve; }),
      markExited: () => markExited(),
    };
    current = gen;
    state = 'running';
    const ctx: SpawnContext = {
      workerId, generation: n, sessionId, credential: gen.credential, fence: gen.fence,
      env: { [workerIdEnv]: workerId, [credentialEnv]: gen.credential, [fenceEnv]: gen.fence },
    };
    let child: WorkerHandle;
    try {
      child = await options.spawn(ctx);
    } catch (e) {
      const error = asError(e);
      emit('fault', { workerId, generation: n, stage: 'spawn', error });
      await handleExit(gen, null, null, error);
      return;
    }
    gen.child = child;
    gen.alive = true;
    let seen = false;
    const once = (code: number | null, signal: string | null, error?: Error) => {
      if (seen) return;
      seen = true;
      void handleExit(gen, code, signal, error);
    };
    child.on('exit', (code, signal) => once(code, signal));
    // Node may emit 'error' without 'exit' when the spawn itself fails.
    child.on('error', error => once(null, null, error));
    emit('spawn', { workerId, generation: n, sessionId, pid: child.pid ?? null });
    // stop() may have run while spawn was in flight.
    if ((state as SupervisorState) === 'stopping') terminate(gen, defaultGraceMs);
  };

  const handleExit = async (gen: Generation, code: number | null, signal: string | null, error?: Error) => {
    gen.alive = false;
    const stopped = state === 'stopping' || state === 'stopped';
    const failed = error !== undefined || code !== 0 || signal !== null;
    if (resetAfterMs !== undefined && now() - gen.startedAt >= resetAfterMs) restarts = 0;
    let reason: ExitReason;
    if (stopped) reason = 'stopped';
    else if (!failed) reason = 'exited';
    else if (restarts < max) reason = 'crashed';
    else reason = 'gave-up';
    const info: ExitInfo = {
      reason, workerId, generation: gen.n, sessionId: gen.sessionId, code, signal, restarts,
      ...(error ? { error } : {}),
    };
    lastExit = info;
    if (!stopped) state = reason === 'crashed' ? 'backoff' : reason === 'exited' ? 'exited' : 'gave-up';
    emit('exit', info);
    try {
      await options.onExit?.(info);
    } catch (e) {
      emit('fault', { workerId, generation: gen.n, stage: 'onExit', error: asError(e) });
    }
    gen.markExited();
    if (reason === 'gave-up') emit('gave-up', info);
    if (reason !== 'crashed' || state !== 'backoff') return;
    const attempt = restarts + 1;
    const delayMs = Math.min(maxBackoffMs, backoffMs * 2 ** (attempt - 1));
    emit('restart', { workerId, generation: gen.n + 1, attempt, delayMs });
    backoffTimer = setTimeout(() => {
      backoffTimer = undefined;
      if (state !== 'backoff') return;
      restarts = attempt;
      void launch();
    }, delayMs);
  };

  const terminate = (gen: Generation, graceMs: number) => {
    if (!gen.alive || !gen.child) return;
    const child = gen.child;
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
    const timer = setTimeout(() => {
      if (gen.alive) { try { child.kill('SIGKILL'); } catch { /* already gone */ } }
    }, graceMs);
    timer.unref?.();
    void gen.exited.finally(() => clearTimeout(timer));
  };

  const live = (): Generation | null => (current && current.alive && state === 'running' ? current : null);

  const status = (): SupervisorStatus => ({
    workerId, state, generation, restarts,
    sessionId: current?.sessionId ?? null,
    pid: current?.alive ? current.child?.pid ?? null : null,
    alive: current?.alive ?? false,
    lastExit,
  });

  const stop = (stopOptions: { graceMs?: number } = {}): Promise<void> => {
    if (stopping) return stopping;
    if (state === 'idle' || state === 'stopped') { state = 'stopped'; return Promise.resolve(); }
    const graceMs = stopOptions.graceMs ?? defaultGraceMs;
    clearTimeout(backoffTimer);
    backoffTimer = undefined;
    state = 'stopping';
    const gen = current;
    stopping = (async () => {
      if (gen) {
        terminate(gen, graceMs);
        // A spawn still in flight has no child yet; launch() terminates it on arrival.
        await gen.exited;
      }
      state = 'stopped';
      emit('stopped', { workerId, generation });
    })().finally(() => { stopping = null; });
    return stopping;
  };

  const shutdown = options.shutdown;
  if (shutdown) {
    if (typeof (shutdown as AbortSignal).addEventListener === 'function' && 'aborted' in shutdown) {
      const signal = shutdown as AbortSignal;
      if (signal.aborted) state = 'stopped';
      else signal.addEventListener('abort', () => { void stop(); }, { once: true });
    } else {
      (shutdown as ShutdownRegistrar).register(options.name ?? `worker:${workerId}`, () => stop());
    }
  }

  return {
    workerId,
    async start() {
      if (stopping) throw new Error('Worker supervisor is stopping');
      if (shutdown && 'aborted' in shutdown && shutdown.aborted) throw new Error('Worker supervisor is shut down');
      if (state === 'running' || state === 'backoff') return status();
      restarts = 0;
      await launch();
      return status();
    },
    stop,
    status,
    verifyCredential(token) {
      const gen = live();
      return gen !== null && same(token, gen.credential);
    },
    isCurrentFence(token, scope) {
      const gen = live();
      if (!gen) return false;
      return same(token, scope === undefined ? gen.fence : scopedFence(gen, scope));
    },
    fenceFor(scope) {
      const gen = live();
      if (!gen) throw new Error('No live worker generation to fence');
      return scopedFence(gen, scope);
    },
    on(event, listener) {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set);
      set.add(listener as (payload: never) => void);
      return () => { set.delete(listener as (payload: never) => void); };
    },
  };
}

const scopedFence = (gen: Generation, scope: string): string =>
  createHmac('sha256', gen.credential).update(`${gen.sessionId}:${scope}`).digest('hex');
