#!/usr/bin/env node
// Rejects machine-local dependency specifiers (`file:` / `link:`) in any
// section a consumer resolves. Run from `pretest` and `prepublishOnly`.
//
// Guards against a bug class that has now shipped twice in tagged releases:
//
//   - service-runtime v0.2.4 AND v0.3.0 shipped
//     `"distributed-core": "file:../distributed-core"` in `dependencies`.
//   - pipeline-runtime shipped `file:../pipeline-worker` in devDependencies
//     (removed in its wave20-a).
//
// Why it needs a gate rather than review: a `file:../sibling` path resolves
// perfectly on the machine that published it, so tests, build, typecheck and
// publish all pass. It only fails for *consumers*, where the sibling doesn't
// exist — and it fails with an error that names nothing useful:
//
//   npm warn reify invalid or damaged lockfile detected
//   npm error Cannot destructure property 'package' of 'node.target' as it is null.
//
// That error cost real debugging time in two repos: it made
// service-runtime v0.2.4 uninstallable for both pipeline-runtime and
// platform-api, and there is nothing in the message pointing at the culprit.
//
// Note on placement: these packages are distributed as `github:` refs, and
// npm does NOT run `prepublishOnly` for a git install — only `prepare`. So
// `prepublishOnly` alone would never fire. It is wired into `pretest` too,
// which runs constantly and catches the bug the moment it is introduced,
// rather than punishing a consumer's install.

import { readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, '..');
const pkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));

const BAD_PROTOCOLS = ['file:', 'link:'];

// Sections a consumer installs from. A bad specifier here breaks them.
const SHIPPED_SECTIONS = [
  'dependencies',
  'peerDependencies',
  'optionalDependencies',
];

// devDependencies are not installed by consumers, but a `file:` entry still
// poisons the committed lockfile and makes `npm ci` non-reproducible on any
// other machine — warn rather than fail.
const LOCAL_SECTIONS = ['devDependencies'];

const errors = [];
const warnings = [];

function scan(section, sink) {
  for (const [name, spec] of Object.entries(pkg[section] ?? {})) {
    if (typeof spec !== 'string') continue;
    const bad = BAD_PROTOCOLS.find((p) => spec.startsWith(p));
    if (bad) sink.push({ section, name, spec, protocol: bad });
  }
}

for (const section of SHIPPED_SECTIONS) scan(section, errors);
for (const section of LOCAL_SECTIONS) scan(section, warnings);

for (const w of warnings) {
  console.warn(
    `[check-local-deps] WARN  ${w.section}.${w.name} = "${w.spec}"\n` +
      `  Not consumer-facing, but it makes this repo's lockfile ` +
      `non-reproducible on other machines.`,
  );
}

if (errors.length > 0) {
  console.error(
    `\n[check-local-deps] FAIL — ${errors.length} machine-local ` +
      `specifier(s) in consumer-facing section(s):\n`,
  );
  for (const e of errors) {
    console.error(`  ${e.section}.${e.name} = "${e.spec}"`);
  }
  console.error(
    `\nThis resolves on your machine and breaks every consumer's install with\n` +
      `"Cannot destructure property 'package' of 'node.target' as it is null."\n\n` +
      `Replace with a published or git specifier, e.g.\n` +
      `  "github:connorhoehn/<repo>#<tag-or-sha>"\n`,
  );
  process.exit(1);
}

console.log(
  `[check-local-deps] OK — no file:/link: specifiers in ` +
    `${SHIPPED_SECTIONS.join(', ')}.`,
);
