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
'crashed'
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
    spawn: {
        workerId: string;
        generation: number;
        sessionId: string;
        pid: number | null;
    };
    exit: ExitInfo;
    restart: {
        workerId: string;
        generation: number;
        attempt: number;
        delayMs: number;
    };
    'gave-up': ExitInfo;
    stopped: {
        workerId: string;
        generation: number;
    };
    /** `spawn` threw or `onExit` rejected. */
    fault: {
        workerId: string;
        generation: number;
        stage: 'spawn' | 'onExit';
        error: Error;
    };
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
    stop(options?: {
        graceMs?: number;
    }): Promise<void>;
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
/**
 * Keep one worker child process alive. Each generation gets a fresh HMAC
 * credential and fence token, so a message from a dead generation is refused.
 * Failures restart with exponential backoff up to `restart.max`, then
 * `onExit({ reason: 'gave-up' })`. `stop()` and shutdown drain with SIGTERM,
 * a grace period, then SIGKILL.
 */
export declare function superviseWorker(options: SuperviseWorkerOptions): WorkerSupervisor;
//# sourceMappingURL=supervise.d.ts.map