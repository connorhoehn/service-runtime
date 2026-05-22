"use strict";
// src/lifecycle/graceful-shutdown.ts
//
// Graceful shutdown manager.
//
// Usage:
//   const sd = createShutdownManager();
//   sd.register('http-server', () => drainHttpServer(server));
//   sd.register('db', async () => { await db.end(); });
//   // SIGTERM / SIGINT handlers are wired automatically on trigger().
//
// On trigger():
//   - Hooks are called in REVERSE registration order (last in, first out).
//   - Each hook is given 10 s (hookTimeoutMs) before a per-hook timeout error.
//   - The entire drain must complete within 30 s (budgetMs) or overall timeout
//     fires and the process exits with code 1.
//   - On clean drain the process exits with code 0 (configurable via onDone).
Object.defineProperty(exports, "__esModule", { value: true });
exports.createShutdownManager = createShutdownManager;
exports.drainHttpServer = drainHttpServer;
function withTimeout(promise, ms, label) {
    return new Promise((resolve, reject) => {
        const tid = setTimeout(() => {
            reject(new Error(`Timeout after ${ms}ms: ${label}`));
        }, ms);
        promise.then((v) => { clearTimeout(tid); resolve(v); }, (e) => { clearTimeout(tid); reject(e); });
    });
}
function createShutdownManager(opts = {}) {
    const { hookTimeoutMs = 10_000, budgetMs = 30_000, logger = console, onDone = (code) => process.exit(code), bindSignals = true, } = opts;
    const hooks = [];
    let triggered = false;
    async function runShutdown(signal) {
        logger.info(`[graceful-shutdown] received ${signal} — draining ${hooks.length} hook(s)`);
        const budget = new Promise((_, reject) => setTimeout(() => reject(new Error(`Overall shutdown budget exceeded (${budgetMs}ms)`)), budgetMs));
        const drain = (async () => {
            // Reverse order: last registered, first drained.
            const toRun = [...hooks].reverse();
            for (const hook of toRun) {
                logger.info(`[graceful-shutdown] running hook: ${hook.name}`);
                try {
                    await withTimeout(Promise.resolve(hook.fn()), hookTimeoutMs, hook.name);
                    logger.info(`[graceful-shutdown] hook done: ${hook.name}`);
                }
                catch (err) {
                    logger.error(`[graceful-shutdown] hook error: ${hook.name}`, err instanceof Error ? err.message : String(err));
                }
            }
        })();
        try {
            await Promise.race([drain, budget]);
            logger.info('[graceful-shutdown] drain complete — exiting 0');
            onDone(0);
        }
        catch (err) {
            logger.error('[graceful-shutdown] budget exceeded — force exit', err instanceof Error ? err.message : String(err));
            onDone(1);
        }
    }
    function trigger(signal = 'manual') {
        if (triggered)
            return;
        triggered = true;
        runShutdown(signal).catch((err) => {
            logger.error('[graceful-shutdown] unexpected error in runShutdown', String(err));
            onDone(1);
        });
    }
    if (bindSignals) {
        process.once('SIGTERM', () => trigger('SIGTERM'));
        process.once('SIGINT', () => trigger('SIGINT'));
    }
    return {
        register(name, fn) {
            hooks.push({ name, fn });
        },
        trigger,
    };
}
/**
 * Close an HTTP server and wait for all in-flight connections to finish.
 * Pass to `sd.register('http', () => drainHttpServer(server))`.
 */
function drainHttpServer(server, timeoutMs = 5_000) {
    return new Promise((resolve, reject) => {
        const tid = setTimeout(() => {
            server.closeAllConnections?.();
            reject(new Error(`drainHttpServer timed out after ${timeoutMs}ms`));
        }, timeoutMs);
        server.close((err) => {
            clearTimeout(tid);
            if (err) {
                reject(err);
            }
            else {
                resolve();
            }
        });
    });
}
//# sourceMappingURL=graceful-shutdown.js.map