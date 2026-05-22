"use strict";
// HMAC-SHA256 signature helpers for inbound webhook verification.
//
// Implementation promoted to distributed-core v0.31.0 so all consumers
// (gateway, platform-api, MNS, MQ, OrgIQ) can import from a single source.
// This module re-exports from DC to preserve backward compatibility for any
// consumer that still imports from `@connorhoehn/service-runtime`.
//
// New code should import directly from `distributed-core`.
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifySignature = exports.computeSignature = exports.computeSignatureHex = exports.generateWebhookSecret = exports.SIGNATURE_HEADER = void 0;
var distributed_core_1 = require("distributed-core");
Object.defineProperty(exports, "SIGNATURE_HEADER", { enumerable: true, get: function () { return distributed_core_1.SIGNATURE_HEADER; } });
Object.defineProperty(exports, "generateWebhookSecret", { enumerable: true, get: function () { return distributed_core_1.generateWebhookSecret; } });
Object.defineProperty(exports, "computeSignatureHex", { enumerable: true, get: function () { return distributed_core_1.computeSignatureHex; } });
Object.defineProperty(exports, "computeSignature", { enumerable: true, get: function () { return distributed_core_1.computeSignature; } });
Object.defineProperty(exports, "verifySignature", { enumerable: true, get: function () { return distributed_core_1.verifySignature; } });
//# sourceMappingURL=webhook-signature.js.map