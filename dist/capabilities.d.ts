export interface CapabilityProvider {
    id: string;
    capabilities: readonly string[];
}
export interface CapabilityRequirement {
    feature: string;
    provider: string;
    capabilities: readonly string[];
}
export interface CapabilityIssue {
    code: 'invalid-declaration' | 'duplicate-provider' | 'missing-provider' | 'missing-capability';
    path: string;
    feature?: string;
    provider?: string;
    capability?: string;
}
export interface CapabilityReport {
    ok: boolean;
    issues: readonly CapabilityIssue[];
}
/** Static declarations only. Live availability belongs in dependency probes. */
export declare function evaluateCapabilities(providers: readonly CapabilityProvider[], requirements: readonly CapabilityRequirement[]): CapabilityReport;
export declare class RuntimeCapabilityError extends Error {
    readonly issues: readonly CapabilityIssue[];
    constructor(issues: readonly CapabilityIssue[]);
}
export declare function assertCapabilities(providers: readonly CapabilityProvider[], requirements: readonly CapabilityRequirement[]): void;
//# sourceMappingURL=capabilities.d.ts.map