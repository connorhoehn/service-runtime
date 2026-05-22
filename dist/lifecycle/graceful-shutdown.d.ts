import type { Server } from 'http';
export interface ShutdownHook {
    name: string;
    fn: () => Promise<void> | void;
}
export interface ShutdownManagerOptions {
    /** Per-hook timeout in ms. Default: 10 000. */
    hookTimeoutMs?: number;
    /** Overall budget in ms before force-exit. Default: 30 000. */
    budgetMs?: number;
    /** Logger. Default: console. */
    logger?: {
        info: (...args: unknown[]) => void;
        warn: (...args: unknown[]) => void;
        error: (...args: unknown[]) => void;
    };
    /** Called after all hooks complete (or after timeout). Default: process.exit. */
    onDone?: (code: number) => void;
    /** Listen for SIGTERM/SIGINT. Default: true. */
    bindSignals?: boolean;
}
export interface ShutdownManager {
    /** Register a cleanup hook. Later registrations run first. */
    register(name: string, fn: () => Promise<void> | void): void;
    /**
     * Trigger graceful shutdown. Safe to call multiple times — subsequent calls
     * are no-ops (shutdown in progress).
     */
    trigger(signal?: string): void;
}
export declare function createShutdownManager(opts?: ShutdownManagerOptions): ShutdownManager;
/**
 * Close an HTTP server and wait for all in-flight connections to finish.
 * Pass to `sd.register('http', () => drainHttpServer(server))`.
 */
export declare function drainHttpServer(server: Server, timeoutMs?: number): Promise<void>;
//# sourceMappingURL=graceful-shutdown.d.ts.map