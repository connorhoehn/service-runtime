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
export declare function maintainAttempt(options: AttemptOptions): Promise<AttemptGuard>;
//# sourceMappingURL=attempt.d.ts.map