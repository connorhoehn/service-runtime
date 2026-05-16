# CLAUDE.md — @connorhoehn/service-runtime

Cross-cutting service runtime primitives shared across the platform.
A small, stable library. Be conservative with changes — every export
is consumed by at least one other agent's repo.

## Commands

```sh
npm test              # Jest — 30+ tests, three test files
npm run build         # tsc → dist/
npm run typecheck     # tsc --noEmit (no emit, fast)
npm run lint          # eslint src/ test/
npm run lint:fix      # eslint --fix
```

All changes must pass `npm test` before committing. The ESLint config
includes a vitest-ban rule — **use Jest, not vitest**.

## Module map

| Source file | Exports |
|---|---|
| `src/service-auth.ts` | `SERVICE_AUTH_HEADER`, `CORRELATION_ID_HEADER`, `SignOptions`, `VerifyOptions`, `VerifyResult`, `signEnvelope()`, `verifyEnvelope()` |
| `src/observability-base.ts` | `createLogger()`, `makeHealthHandler()`, and all supporting types |
| `src/webhook-signature.ts` | `SIGNATURE_HEADER`, `generateWebhookSecret()`, `computeSignature()`, `verifySignature()` |
| `src/index.ts` | Re-exports all three modules |

## Coding conventions

- **TypeScript strict mode.** No `any`, no `ts-ignore` without a comment.
- **No runtime dependencies** beyond `pino` (peer). Keep it that way — every
  adopter pulls in what they pin.
- **Jest** is the test runner. One `*.test.ts` per module under `test/`.
- **ESLint v9** (`eslint.config.mjs`). The vitest-ban rule rejects vitest imports.
- **No comments unless the WHY is non-obvious.** Identifiers should be self-explaining.
- **No `^` ranges** in dependencies. Consumers pin specifically because this is
  pre-1.0.

## Versioning

Pre-1.0. Bump `package.json` version on every API-surface change:
- Patch: bug fix, internal refactor, test addition.
- Minor: new export (additive).
- Major: breaking change (avoid; raise a blocker first).

After bumping, build (`npm run build`) and push so consumers can pin the new tag.

## Key design decisions

- **`signEnvelope`/`verifyEnvelope`** use HMAC-SHA256 over JWT intentionally —
  smaller wire format (~80 bytes vs ~200), no `alg:none` footgun, direct
  control over TTL and clock-skew knobs.
- **Payload canonicalisation** (sorted-key JSON) means two structurally-equal
  bodies sign identically; key-order differences don't break verification.
- **`secret: string | string[]`** on the verifier enables zero-downtime key
  rotation: deploy new secret, update verifiers to accept both, stagger
  signers, drop old secret.
- **`makeHealthHandler`** runs all checks in parallel with per-check timeouts
  so one slow dependency can't hang the entire probe.
- **`pino-pretty`** is try-required in dev mode but is NOT listed as a
  devDependency — install it locally if you want pretty-printed logs
  during development.
