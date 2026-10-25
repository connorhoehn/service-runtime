"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RuntimeCapabilityError = void 0;
exports.evaluateCapabilities = evaluateCapabilities;
exports.assertCapabilities = assertCapabilities;
const identifier = /^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$/;
function validId(value) {
    return typeof value === 'string' && identifier.test(value);
}
/** Static declarations only. Live availability belongs in dependency probes. */
function evaluateCapabilities(providers, requirements) {
    const issues = [];
    const available = new Map();
    const duplicates = new Set();
    const capabilities = (values, path) => {
        const result = new Set();
        if (!Array.isArray(values)) {
            issues.push({ code: 'invalid-declaration', path });
            return result;
        }
        for (let i = 0; i < values.length; i++) {
            if (validId(values[i]))
                result.add(values[i]);
            else
                issues.push({ code: 'invalid-declaration', path: `${path}[${i}]` });
        }
        return result;
    };
    for (let i = 0; i < providers.length; i++) {
        const item = providers[i];
        const path = `providers[${i}]`;
        const offered = capabilities(item?.capabilities, `${path}.capabilities`);
        if (!validId(item?.id)) {
            issues.push({ code: 'invalid-declaration', path: `${path}.id` });
            continue;
        }
        if (available.has(item.id)) {
            duplicates.add(item.id);
            issues.push({ code: 'duplicate-provider', path, provider: item.id });
        }
        else
            available.set(item.id, offered);
    }
    for (let i = 0; i < requirements.length; i++) {
        const item = requirements[i];
        const path = `requirements[${i}]`;
        const required = capabilities(item?.capabilities, `${path}.capabilities`);
        const featureValid = validId(item?.feature);
        const providerValid = validId(item?.provider);
        if (!featureValid)
            issues.push({ code: 'invalid-declaration', path: `${path}.feature` });
        if (!providerValid)
            issues.push({ code: 'invalid-declaration', path: `${path}.provider` });
        if (!featureValid || !providerValid)
            continue;
        const context = { path, feature: item.feature, provider: item.provider };
        const offered = available.get(item.provider);
        if (!offered)
            issues.push({ code: 'missing-provider', ...context });
        else if (!duplicates.has(item.provider)) {
            for (const capability of required) {
                if (!offered.has(capability))
                    issues.push({ code: 'missing-capability', ...context, capability });
            }
        }
    }
    return { ok: issues.length === 0, issues };
}
class RuntimeCapabilityError extends Error {
    issues;
    constructor(issues) {
        super(`Runtime capability requirements failed: ${issues.map(issue => `${issue.path}: ${issue.code}${issue.capability ? ` (${issue.capability})` : ''}`).join('; ')}`);
        this.name = 'RuntimeCapabilityError';
        this.issues = issues.map(issue => ({ ...issue }));
    }
}
exports.RuntimeCapabilityError = RuntimeCapabilityError;
function assertCapabilities(providers, requirements) {
    const report = evaluateCapabilities(providers, requirements);
    if (!report.ok)
        throw new RuntimeCapabilityError(report.issues);
}
//# sourceMappingURL=capabilities.js.map