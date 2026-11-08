"use strict";
// One explicit switch for every insecure local-development shortcut.
//
// The convention (aws-agentcore docs/fail-open-audit.md §2): a security default
// may open only when INSECURE_DEV_MODE=true is set AND NODE_ENV is not
// 'production'. Hosts read the flag through this helper once at start-up and
// pass the answer down as plain options (`insecure: true`, `disabled: true`);
// libraries never read the environment themselves.
//
// NODE_ENV only vetoes: the explicit flag is the opt-in, and NODE_ENV=production
// overrides it. An unset NODE_ENV does NOT veto the flag (a bare
// `INSECURE_DEV_MODE=true` is a deliberate act), but it must count as
// production for every decision that is keyed on NODE_ENV alone — no default
// may open just because NODE_ENV is missing, which is how the images that
// forgot to set it used to run open.
Object.defineProperty(exports, "__esModule", { value: true });
exports.INSECURE_DEV_FLAG = void 0;
exports.insecureDevMode = insecureDevMode;
exports.assertDevShortcutAllowed = assertDevShortcutAllowed;
exports.announceInsecureDevMode = announceInsecureDevMode;
exports.resetInsecureDevModeAnnouncement = resetInsecureDevModeAnnouncement;
exports.INSECURE_DEV_FLAG = 'INSECURE_DEV_MODE';
/** The explicit dev flag is on (trimmed, case-insensitive `true`), and this is not production. */
function insecureDevMode(env = process.env) {
    return (env[exports.INSECURE_DEV_FLAG] ?? '').trim().toLowerCase() === 'true' && env['NODE_ENV'] !== 'production';
}
/**
 * Boot gate for a named shortcut (`SKIP_AUTH`, `AUTH_DEMO_MODE`, `MNS_INSECURE_CLUSTER`, …):
 * the shortcut is set but the dev flag is not, or this is production. Throws
 * so the process refuses to start instead of running open by accident.
 */
function assertDevShortcutAllowed(shortcut, env = process.env) {
    const value = (env[shortcut] ?? '').trim().toLowerCase();
    if (value !== 'true' && value !== '1')
        return;
    if (env['NODE_ENV'] === 'production') {
        throw new Error(`${shortcut}=${env[shortcut]} is not allowed in production`);
    }
    if (!insecureDevMode(env)) {
        throw new Error(`${shortcut}=${env[shortcut]} requires ${exports.INSECURE_DEV_FLAG}=true (local development only)`);
    }
}
let announced = false;
/**
 * Log the one loud line a process in dev mode must print at start-up (once per
 * process). Returns the mode so a host can write `const insecure = announceInsecureDevMode()`.
 */
function announceInsecureDevMode(env = process.env, log = (line) => console.warn(line)) {
    const on = insecureDevMode(env);
    if (on && !announced) {
        announced = true;
        log(`[${exports.INSECURE_DEV_FLAG}] insecure development mode is ON: authentication, authorization and signing shortcuts are enabled. Never set this in a deployed environment.`);
    }
    return on;
}
/** Test seam: forget that the start-up line was printed. */
function resetInsecureDevModeAnnouncement() { announced = false; }
//# sourceMappingURL=insecure-dev-mode.js.map