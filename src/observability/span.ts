// src/observability/span.ts
//
// Re-exports DC's `withSpan` + exposes `createTracer` for consumers that
// need to open spans tagged under their own service name.
//
// This module deliberately wraps rather than re-implementing so there's a
// single canonical implementation (in distributed-core) and consumers that
// already import from DC can migrate to this path transparently — the types
// and signatures are identical.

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
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function createTracer(serviceName: string): ReturnType<typeof trace.getTracer> {
  return trace.getTracer(serviceName);
}
