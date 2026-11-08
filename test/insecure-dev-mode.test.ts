import {
  INSECURE_DEV_FLAG, announceInsecureDevMode, assertDevShortcutAllowed, insecureDevMode, resetInsecureDevModeAnnouncement,
} from '../src/config/insecure-dev-mode';

describe('insecureDevMode', () => {
  it('is off with nothing set, and an unset NODE_ENV counts as production', () => {
    expect(insecureDevMode({})).toBe(false);
    expect(insecureDevMode({ NODE_ENV: 'development' })).toBe(false);
  });
  it('is on only for the literal flag outside production (trimmed, any case)', () => {
    expect(insecureDevMode({ INSECURE_DEV_MODE: 'true' })).toBe(true);
    expect(insecureDevMode({ INSECURE_DEV_MODE: ' TRUE ', NODE_ENV: 'development' })).toBe(true);
    expect(insecureDevMode({ INSECURE_DEV_MODE: '1' })).toBe(false);
    expect(insecureDevMode({ INSECURE_DEV_MODE: 'yes' })).toBe(false);
    expect(insecureDevMode({ INSECURE_DEV_MODE: 'true', NODE_ENV: 'production' })).toBe(false);
  });
  it('reads process.env by default', () => {
    const saved = process.env[INSECURE_DEV_FLAG];
    process.env[INSECURE_DEV_FLAG] = 'true';
    const prodSaved = process.env['NODE_ENV'];
    delete process.env['NODE_ENV'];
    try { expect(insecureDevMode()).toBe(true); } finally {
      if (saved === undefined) delete process.env[INSECURE_DEV_FLAG]; else process.env[INSECURE_DEV_FLAG] = saved;
      if (prodSaved === undefined) delete process.env['NODE_ENV']; else process.env['NODE_ENV'] = prodSaved;
    }
  });
});

describe('assertDevShortcutAllowed', () => {
  it('lets an unset or false shortcut through', () => {
    expect(() => assertDevShortcutAllowed('SKIP_AUTH', {})).not.toThrow();
    expect(() => assertDevShortcutAllowed('SKIP_AUTH', { SKIP_AUTH: 'false', NODE_ENV: 'production' })).not.toThrow();
  });
  it('refuses the shortcut without the dev flag, naming both', () => {
    expect(() => assertDevShortcutAllowed('SKIP_AUTH', { SKIP_AUTH: 'true' }))
      .toThrow(/SKIP_AUTH=true requires INSECURE_DEV_MODE=true/);
    expect(() => assertDevShortcutAllowed('AUTH_DEMO_MODE', { AUTH_DEMO_MODE: '1' })).toThrow(/AUTH_DEMO_MODE=1 requires/);
  });
  it('refuses the shortcut in production even with the flag', () => {
    expect(() => assertDevShortcutAllowed('SKIP_AUTH', { SKIP_AUTH: 'true', INSECURE_DEV_MODE: 'true', NODE_ENV: 'production' }))
      .toThrow(/not allowed in production/);
  });
  it('allows the shortcut under the flag outside production', () => {
    expect(() => assertDevShortcutAllowed('SKIP_AUTH', { SKIP_AUTH: 'true', INSECURE_DEV_MODE: 'true' })).not.toThrow();
  });
});

describe('announceInsecureDevMode', () => {
  beforeEach(() => resetInsecureDevModeAnnouncement());
  it('prints one loud line, once, and returns the mode', () => {
    const lines: string[] = [];
    expect(announceInsecureDevMode({ INSECURE_DEV_MODE: 'true' }, (l) => lines.push(l))).toBe(true);
    expect(announceInsecureDevMode({ INSECURE_DEV_MODE: 'true' }, (l) => lines.push(l))).toBe(true);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/INSECURE_DEV_MODE.*ON/);
  });
  it('prints nothing when the mode is off', () => {
    const lines: string[] = [];
    expect(announceInsecureDevMode({}, (l) => lines.push(l))).toBe(false);
    expect(lines).toEqual([]);
  });
});
