"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.maintainAttempt = maintainAttempt;
const node_perf_hooks_1 = require("node:perf_hooks");
/** The store's fence remains authoritative. A late or unconfirmed renewal
 * aborts local work, including while transport is hanging. */
async function maintainAttempt(options) {
    const { renew, leaseMs, signal, now = () => node_perf_hooks_1.performance.now() } = options;
    const intervalMs = options.intervalMs ?? Math.min(10_000, leaseMs / 3);
    if (!Number.isFinite(leaseMs) || leaseMs <= 0 || !Number.isFinite(intervalMs) || intervalMs <= 0 || intervalMs >= leaseMs) {
        throw new Error('Attempt lease and renewal interval must be positive, with interval below lease');
    }
    const controller = new AbortController();
    let deadline = now() + leaseMs;
    let stopped = false;
    let timer;
    let watchdog;
    const clear = () => { clearTimeout(timer); clearTimeout(watchdog); };
    const lose = (reason) => {
        if (controller.signal.aborted)
            return;
        clear();
        controller.abort(reason instanceof Error ? reason : new Error('Attempt lost ownership'));
        signal?.removeEventListener('abort', externalAbort);
    };
    const externalAbort = () => lose(signal?.reason);
    if (signal?.aborted)
        lose(signal.reason);
    else
        signal?.addEventListener('abort', externalAbort, { once: true });
    const assertLive = () => {
        if (!stopped && now() >= deadline)
            lose(new Error('Attempt heartbeat deadline elapsed'));
        controller.signal.throwIfAborted();
        if (stopped)
            throw new Error('Attempt stopped');
    };
    const run = (work) => new Promise((resolve, reject) => {
        assertLive();
        const abort = () => reject(controller.signal.reason);
        controller.signal.addEventListener('abort', abort, { once: true });
        // Observe late rejection even after fencing; never leave abandoned IO unhandled.
        void Promise.resolve().then(() => { assertLive(); return work(controller.signal); }).then(value => {
            assertLive();
            resolve(value);
        }).catch(reject).finally(() => controller.signal.removeEventListener('abort', abort));
        if (controller.signal.aborted)
            abort();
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
            if (!held || now() >= sentAt + leaseMs)
                throw new Error('Attempt renewal was rejected or late');
            deadline = sentAt + leaseMs;
            armDeadline();
            timer = setTimeout(() => { void tick(); }, intervalMs);
            timer.unref?.();
        }
        catch (error) {
            lose(error);
        }
    };
    assertLive();
    armDeadline();
    await tick();
    assertLive();
    return {
        signal: controller.signal, assertLive, run,
        stop(reason = new Error('Attempt stopped')) {
            if (stopped)
                return;
            stopped = true;
            lose(reason);
        },
    };
}
//# sourceMappingURL=attempt.js.map