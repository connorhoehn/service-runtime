export declare class JsonBodyTooLargeError extends Error {
    /** Cap (in bytes) the body exceeded. */
    readonly maxBytes: number;
    constructor(maxBytes: number);
}
export declare class JsonBodyParseError extends Error {
    /** Underlying SyntaxError from JSON.parse, exposed for diagnostics. */
    readonly cause?: unknown;
    constructor(message: string, cause?: unknown);
}
export declare class JsonBodyTimeoutError extends Error {
    /** Timeout (ms) that fired. */
    readonly timeoutMs: number;
    constructor(timeoutMs: number);
}
//# sourceMappingURL=errors.d.ts.map