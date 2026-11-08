export declare const INSECURE_DEV_FLAG = "INSECURE_DEV_MODE";
/** The explicit dev flag is on (trimmed, case-insensitive `true`), and this is not production. */
export declare function insecureDevMode(env?: NodeJS.ProcessEnv): boolean;
/**
 * Boot gate for a named shortcut (`SKIP_AUTH`, `AUTH_DEMO_MODE`, `MNS_INSECURE_CLUSTER`, …):
 * the shortcut is set but the dev flag is not, or this is production. Throws
 * so the process refuses to start instead of running open by accident.
 */
export declare function assertDevShortcutAllowed(shortcut: string, env?: NodeJS.ProcessEnv): void;
/**
 * Log the one loud line a process in dev mode must print at start-up (once per
 * process). Returns the mode so a host can write `const insecure = announceInsecureDevMode()`.
 */
export declare function announceInsecureDevMode(env?: NodeJS.ProcessEnv, log?: (line: string) => void): boolean;
/** Test seam: forget that the start-up line was printed. */
export declare function resetInsecureDevModeAnnouncement(): void;
//# sourceMappingURL=insecure-dev-mode.d.ts.map