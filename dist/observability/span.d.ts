export { withSpan, context, trace } from 'distributed-core';
import { trace } from 'distributed-core';
/**
 * Get (or create) an OTel tracer for the given service name.
 *
 * Use the returned `Tracer` directly for advanced span operations:
 *   `tracer.startActiveSpan(...)`, `tracer.startSpan(...)`.
 *
 * For the common case — run a function inside a named span — prefer
 * `withSpan(name, attrs, fn, { tracerName: serviceName })` which handles
 * status, error recording, and end() automatically.
 */
export declare function createTracer(serviceName: string): ReturnType<typeof trace.getTracer>;
//# sourceMappingURL=span.d.ts.map