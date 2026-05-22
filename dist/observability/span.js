"use strict";
// src/observability/span.ts
//
// Re-exports DC's `withSpan` + exposes `createTracer` for consumers that
// need to open spans tagged under their own service name.
//
// This module deliberately wraps rather than re-implementing so there's a
// single canonical implementation (in distributed-core) and consumers that
// already import from DC can migrate to this path transparently — the types
// and signatures are identical.
Object.defineProperty(exports, "__esModule", { value: true });
exports.trace = exports.context = exports.withSpan = void 0;
exports.createTracer = createTracer;
var distributed_core_1 = require("distributed-core");
Object.defineProperty(exports, "withSpan", { enumerable: true, get: function () { return distributed_core_1.withSpan; } });
Object.defineProperty(exports, "context", { enumerable: true, get: function () { return distributed_core_1.context; } });
Object.defineProperty(exports, "trace", { enumerable: true, get: function () { return distributed_core_1.trace; } });
const distributed_core_2 = require("distributed-core");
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
function createTracer(serviceName) {
    return distributed_core_2.trace.getTracer(serviceName);
}
//# sourceMappingURL=span.js.map