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

const identifier = /^[a-zA-Z][a-zA-Z0-9_.:-]{0,95}$/;
function validId(value: unknown): value is string {
  return typeof value === 'string' && identifier.test(value);
}

/** Static declarations only. Live availability belongs in dependency probes. */
export function evaluateCapabilities(
  providers: readonly CapabilityProvider[],
  requirements: readonly CapabilityRequirement[],
): CapabilityReport {
  const issues: CapabilityIssue[] = [];
  const available = new Map<string, Set<string>>();
  const duplicates = new Set<string>();
  const capabilities = (values: readonly string[], path: string): Set<string> => {
    const result = new Set<string>();
    if (!Array.isArray(values)) {
      issues.push({ code: 'invalid-declaration', path });
      return result;
    }
    for (let i = 0; i < values.length; i++) {
      if (validId(values[i])) result.add(values[i]);
      else issues.push({ code: 'invalid-declaration', path: `${path}[${i}]` });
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
    } else available.set(item.id, offered);
  }
  for (let i = 0; i < requirements.length; i++) {
    const item = requirements[i];
    const path = `requirements[${i}]`;
    const required = capabilities(item?.capabilities, `${path}.capabilities`);
    const featureValid = validId(item?.feature);
    const providerValid = validId(item?.provider);
    if (!featureValid) issues.push({ code: 'invalid-declaration', path: `${path}.feature` });
    if (!providerValid) issues.push({ code: 'invalid-declaration', path: `${path}.provider` });
    if (!featureValid || !providerValid) continue;
    const context = { path, feature: item.feature, provider: item.provider };
    const offered = available.get(item.provider);
    if (!offered) issues.push({ code: 'missing-provider', ...context });
    else if (!duplicates.has(item.provider)) {
      for (const capability of required) {
        if (!offered.has(capability)) issues.push({ code: 'missing-capability', ...context, capability });
      }
    }
  }
  return { ok: issues.length === 0, issues };
}

export class RuntimeCapabilityError extends Error {
  readonly issues: readonly CapabilityIssue[];
  constructor(issues: readonly CapabilityIssue[]) {
    super(`Runtime capability requirements failed: ${issues.map(issue =>
      `${issue.path}: ${issue.code}${issue.capability ? ` (${issue.capability})` : ''}`).join('; ')}`);
    this.name = 'RuntimeCapabilityError';
    this.issues = issues.map(issue => ({ ...issue }));
  }
}

export function assertCapabilities(
  providers: readonly CapabilityProvider[],
  requirements: readonly CapabilityRequirement[],
): void {
  const report = evaluateCapabilities(providers, requirements);
  if (!report.ok) throw new RuntimeCapabilityError(report.issues);
}
