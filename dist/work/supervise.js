"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.superviseWorker = superviseWorker;
const node_crypto_1 = require("node:crypto");
const node_perf_hooks_1 = require("node:perf_hooks");
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length &&
    (0, node_crypto_1.timingSafeEqual)(Buffer.from(a), Buffer.from(b));
const asError = (e) => (e instanceof Error ? e : new Error(String(e)));
/**
 * Keep one worker child process alive. Each generation gets a fresh HMAC
 * credential and fence token, so a message from a dead generation is refused.
 * Failures restart with exponential backoff up to `restart.max`, then
 * `onExit({ reason: 'gave-up' })`. `stop()` and shutdown drain with SIGTERM,
 * a grace period, then SIGKILL.
 */
function superviseWorker(options) {
    const workerId = options.workerId ?? (0, node_crypto_1.randomUUID)();
    const secret = options.credential?.secret ?? (0, node_crypto_1.randomBytes)(32);
    const credentialEnv = options.credential?.env ?? 'WORKER_CREDENTIAL';
    const fenceEnv = options.fence?.env ?? 'WORKER_FENCE';
    const workerIdEnv = options.workerIdEnv ?? 'WORKER_ID';
    const backoffMs = options.restart?.backoffMs ?? 1000;
    const maxBackoffMs = options.restart?.maxBackoffMs ?? 30_000;
    const max = options.restart?.max ?? 5;
    const resetAfterMs = options.restart?.resetAfterMs;
    const defaultGraceMs = options.graceMs ?? 5000;
    const now = options.now ?? (() => node_perf_hooks_1.performance.now());
    if (typeof options.spawn !== 'function')
        throw new Error('superviseWorker needs a spawn function');
    if (Buffer.byteLength(secret) < 32)
        throw new Error('Worker credential secret must be at least 32 bytes');
    for (const [label, value] of [['backoffMs', backoffMs], ['maxBackoffMs', maxBackoffMs], ['max', max], ['graceMs', defaultGraceMs]]) {
        if (!Number.isFinite(value) || value < 0)
            throw new Error(`superviseWorker ${label} must be a non-negative number`);
    }
    if (!Number.isInteger(max))
        throw new Error('superviseWorker restart.max must be an integer');
    const listeners = new Map();
    const emit = (event, payload) => {
        for (const fn of [...(listeners.get(event) ?? [])]) {
            try {
                fn(payload);
            }
            catch { /* a listener cannot break supervision */ }
        }
    };
    let state = 'idle';
    let generation = 0;
    let restarts = 0;
    let current = null;
    let lastExit = null;
    let backoffTimer;
    let stopping = null;
    const issueCredential = (n, sessionId) => {
        const nonce = (0, node_crypto_1.randomBytes)(16).toString('hex');
        const mac = (0, node_crypto_1.createHmac)('sha256', secret).update(`${workerId}:${n}:${sessionId}:${nonce}`).digest('hex');
        return `${n}.${nonce}.${mac}`;
    };
    const launch = async () => {
        const n = ++generation;
        const sessionId = (0, node_crypto_1.randomUUID)();
        let markExited = () => undefined;
        const gen = {
            n, sessionId,
            credential: issueCredential(n, sessionId),
            fence: `${n}.${(0, node_crypto_1.randomBytes)(16).toString('hex')}`,
            child: null, alive: false, startedAt: now(),
            exited: new Promise(resolve => { markExited = resolve; }),
            markExited: () => markExited(),
        };
        current = gen;
        state = 'running';
        const ctx = {
            workerId, generation: n, sessionId, credential: gen.credential, fence: gen.fence,
            env: { [workerIdEnv]: workerId, [credentialEnv]: gen.credential, [fenceEnv]: gen.fence },
        };
        let child;
        try {
            child = await options.spawn(ctx);
        }
        catch (e) {
            const error = asError(e);
            emit('fault', { workerId, generation: n, stage: 'spawn', error });
            await handleExit(gen, null, null, error);
            return;
        }
        gen.child = child;
        gen.alive = true;
        let seen = false;
        const once = (code, signal, error) => {
            if (seen)
                return;
            seen = true;
            void handleExit(gen, code, signal, error);
        };
        child.on('exit', (code, signal) => once(code, signal));
        // Node may emit 'error' without 'exit' when the spawn itself fails.
        child.on('error', error => once(null, null, error));
        emit('spawn', { workerId, generation: n, sessionId, pid: child.pid ?? null });
        // stop() may have run while spawn was in flight.
        if (state === 'stopping')
            terminate(gen, defaultGraceMs);
    };
    const handleExit = async (gen, code, signal, error) => {
        gen.alive = false;
        const stopped = state === 'stopping' || state === 'stopped';
        const failed = error !== undefined || code !== 0 || signal !== null;
        if (resetAfterMs !== undefined && now() - gen.startedAt >= resetAfterMs)
            restarts = 0;
        let reason;
        if (stopped)
            reason = 'stopped';
        else if (!failed)
            reason = 'exited';
        else if (restarts < max)
            reason = 'crashed';
        else
            reason = 'gave-up';
        const info = {
            reason, workerId, generation: gen.n, sessionId: gen.sessionId, code, signal, restarts,
            ...(error ? { error } : {}),
        };
        lastExit = info;
        if (!stopped)
            state = reason === 'crashed' ? 'backoff' : reason === 'exited' ? 'exited' : 'gave-up';
        emit('exit', info);
        try {
            await options.onExit?.(info);
        }
        catch (e) {
            emit('fault', { workerId, generation: gen.n, stage: 'onExit', error: asError(e) });
        }
        gen.markExited();
        if (reason === 'gave-up')
            emit('gave-up', info);
        if (reason !== 'crashed' || state !== 'backoff')
            return;
        const attempt = restarts + 1;
        const delayMs = Math.min(maxBackoffMs, backoffMs * 2 ** (attempt - 1));
        emit('restart', { workerId, generation: gen.n + 1, attempt, delayMs });
        backoffTimer = setTimeout(() => {
            backoffTimer = undefined;
            if (state !== 'backoff')
                return;
            restarts = attempt;
            void launch();
        }, delayMs);
    };
    const terminate = (gen, graceMs) => {
        if (!gen.alive || !gen.child)
            return;
        const child = gen.child;
        try {
            child.kill('SIGTERM');
        }
        catch { /* already gone */ }
        const timer = setTimeout(() => {
            if (gen.alive) {
                try {
                    child.kill('SIGKILL');
                }
                catch { /* already gone */ }
            }
        }, graceMs);
        timer.unref?.();
        void gen.exited.finally(() => clearTimeout(timer));
    };
    const live = () => (current && current.alive && state === 'running' ? current : null);
    const status = () => ({
        workerId, state, generation, restarts,
        sessionId: current?.sessionId ?? null,
        pid: current?.alive ? current.child?.pid ?? null : null,
        alive: current?.alive ?? false,
        lastExit,
    });
    const stop = (stopOptions = {}) => {
        if (stopping)
            return stopping;
        if (state === 'idle' || state === 'stopped') {
            state = 'stopped';
            return Promise.resolve();
        }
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
        if (typeof shutdown.addEventListener === 'function' && 'aborted' in shutdown) {
            const signal = shutdown;
            if (signal.aborted)
                state = 'stopped';
            else
                signal.addEventListener('abort', () => { void stop(); }, { once: true });
        }
        else {
            shutdown.register(options.name ?? `worker:${workerId}`, () => stop());
        }
    }
    return {
        workerId,
        async start() {
            if (stopping)
                throw new Error('Worker supervisor is stopping');
            if (shutdown && 'aborted' in shutdown && shutdown.aborted)
                throw new Error('Worker supervisor is shut down');
            if (state === 'running' || state === 'backoff')
                return status();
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
            if (!gen)
                return false;
            return same(token, scope === undefined ? gen.fence : scopedFence(gen, scope));
        },
        fenceFor(scope) {
            const gen = live();
            if (!gen)
                throw new Error('No live worker generation to fence');
            return scopedFence(gen, scope);
        },
        on(event, listener) {
            const set = listeners.get(event) ?? new Set();
            listeners.set(event, set);
            set.add(listener);
            return () => { set.delete(listener); };
        },
    };
}
const scopedFence = (gen, scope) => (0, node_crypto_1.createHmac)('sha256', gen.credential).update(`${gen.sessionId}:${scope}`).digest('hex');
//# sourceMappingURL=supervise.js.map