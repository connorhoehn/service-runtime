import { assertCapabilities, evaluateCapabilities, RuntimeCapabilityError } from '../src/capabilities';

describe('static runtime capability requirements', () => {
  it('allows ephemeral features alongside durable features without mutating declarations', () => {
    const providers = Object.freeze([
      Object.freeze({ id: 'presence', capabilities: Object.freeze(['ephemeral']) }),
      Object.freeze({ id: 'jobs', capabilities: Object.freeze(['persistent', 'shared', 'conditional-write']) }),
    ]);
    const requirements = Object.freeze([
      Object.freeze({ feature: 'cursors', provider: 'presence', capabilities: Object.freeze(['ephemeral']) }),
      Object.freeze({ feature: 'worker', provider: 'jobs', capabilities: Object.freeze(['persistent', 'conditional-write']) }),
    ]);
    expect(evaluateCapabilities(providers, requirements)).toEqual({ ok: true, issues: [] });
    expect(() => assertCapabilities(providers, requirements)).not.toThrow();
  });

  it('collects every unsupported requirement before startup can open resources', () => {
    const report = evaluateCapabilities([{ id: 'memory', capabilities: ['ephemeral'] }], [
      { feature: 'jobs', provider: 'memory', capabilities: ['persistent', 'conditional-write'] },
      { feature: 'replicas', provider: 'memory', capabilities: ['shared'] },
      { feature: 'events', provider: 'broker', capabilities: ['persistent'] },
    ]);
    expect(report.ok).toBe(false);
    expect(report.issues.map(i => i.code)).toEqual([
      'missing-capability', 'missing-capability', 'missing-capability', 'missing-provider',
    ]);
    expect(() => assertCapabilities([], [{ feature: 'jobs', provider: 'db', capabilities: ['persistent'] }]))
      .toThrow(RuntimeCapabilityError);
  });

  it('rejects ambiguous provider identities instead of merging their capabilities', () => {
    const report = evaluateCapabilities([
      { id: 'db', capabilities: ['persistent'] }, { id: 'db', capabilities: ['shared'] },
    ], [{ feature: 'jobs', provider: 'db', capabilities: ['persistent', 'shared'] }]);
    expect(report.issues).toEqual([{ code: 'duplicate-provider', path: 'providers[1]', provider: 'db' }]);
  });

  it('reports malformed declaration locations without echoing secret values', () => {
    const secret = 'https://user:secret@private.example/db';
    const report = evaluateCapabilities([{ id: secret, capabilities: [secret] }], [
      { feature: secret, provider: secret, capabilities: [secret] },
    ]);
    expect(report.issues).toHaveLength(5);
    expect(JSON.stringify(report)).not.toContain(secret);
    expect(new RuntimeCapabilityError(report.issues).message).not.toContain(secret);
  });

  it('rejects sparse and malformed runtime inputs instead of dropping required capabilities', () => {
    const sparse = new Array<string>(1);
    expect(evaluateCapabilities([{ id: 'db', capabilities: [] }], [
      { feature: 'jobs', provider: 'db', capabilities: sparse },
    ]).issues).toEqual([{ code: 'invalid-declaration', path: 'requirements[0].capabilities[0]' }]);
    expect(evaluateCapabilities([{ id: 'db', capabilities: null as unknown as string[] }], []).ok).toBe(false);
  });
});
