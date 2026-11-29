#!/usr/bin/env node
// Single entry point: `ci-proof-kit <tool> [args...]` runs the matching package's own CLI.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// entry: path inside packages/<tool>; sub: the tool's CLI expects its own name as the first argument;
// python: run with Python 3 instead of Node; build: run "npm run build" first.
const tools = {
  "evidencefit": {"entry":"bin/evidencefit.js","about":"Check whether test receipts cover the exact revision, environment, scenario, and any same-run requirement for a verification claim"},
  "first-failure": {"entry":"cli.mjs","sub":true,"about":"Return earliest supported failure with source lines, excerpt, and attribution or unknown"},
  "last-green-delta": {"entry":"cli.mjs","sub":true,"about":"Select most recent comparable lane and list changed evidence fields separately"},
  "ci-blocker-graph": {"entry":"cli.mjs","sub":true,"about":"Trace captured CI jobs to evidenced prerequisites, approval gates and failures"},
  "ci-checkout-identity": {"entry":"cli.mjs","sub":true,"about":"Compare a PR head with the observed CI checkout and verify a merge ref against its supplied base"},
  "ci-artifact-wiring": {"entry":"cli.mjs","sub":true,"about":"Resolve supplied artifact producers and consumers by job and matrix cell"},
  "test-collection-receipt": {"entry":"cli.mjs","sub":true,"about":"Compare a pinned test list with observed collection and identify missing or duplicate tests"},
  "distinct-test-total": {"entry":"cli.mjs","sub":true,"about":"Deduplicate stable test IDs across comparable runs and keep count-only runs separate"},
  "test-matrix-picker": {"entry":"cli.mjs","sub":true,"about":"Keep mandatory cases, then greedily cover explicit axis obligations with reproducible tie-breaks; list uncovered obligations"},
  "check-order-tuner": {"entry":"cli.mjs","sub":true,"about":"Propose a stable dependency-valid order prioritizing observed cheap failures; retain all check IDs"},
  "compatibility-snapshot": {"entry":"cli.mjs","sub":true,"about":"Compare observed public flags, exit codes, and JSON field types, separating breaking and additive changes"},
  "readme-rehearsal": {"entry":"cli.mjs","sub":true,"about":"Compare opted-in marked shell examples against explicit local execution receipts and mark missing evidence unrun"},
  "gatebudget": {"entry":"bin/gatebudget.js","about":"Decide whether a prescribed test gate fits measured free space, reserve, and peak usage for the checkout, temp, and cache volumes"},
  "log-page-proof": {"entry":"cli.mjs","sub":true,"about":"Check captured log pagination, time window and expected record IDs for incomplete exports"},
  "runtime-floor-proof": {"entry":"cli.mjs","sub":true,"about":"Check the exact declared Node version floor and captured versions against supplied dependency ranges"},
  "pack-entry-reach": {"entry":"cli.mjs","sub":true,"about":"Check that literal package entry points target files in a captured archive"},
  "dependency-artifact-shape": {"entry":"cli.mjs","sub":true,"about":"Compare supported package manifest fields against normalized metadata from a supplied artifact"},
  "bundle-base-proof": {"entry":"cli.mjs","sub":true,"about":"Check supplied bundle prerequisite availability separately from readiness for the requested comparison base"},
  "gitlink-readback": {"entry":"cli.mjs","sub":true,"about":"Compare supplied Git submodule pointers with observed nested checkout revisions"},
  "artifact-freshness-check": {"entry":"cli.mjs","sub":true,"about":"Assess generation evidence on each path independent of whether bytes changed"},
  "expiring-evidence": {"entry":"cli.mjs","sub":true,"about":"Find open claims that lose their last available artifact inside the horizon; show regeneration reference"},
};

function usage() {
  const width = Math.max(...Object.keys(tools).map((name) => name.length));
  console.log('Usage: ci-proof-kit <tool> [args...]\n       ci-proof-kit <tool> --help\n\nTools:');
  for (const [name, tool] of Object.entries(tools)) console.log(`  ${name.padEnd(width)}  ${tool.about}`);
}

const [name, ...args] = process.argv.slice(2);
if (!name || name === '--help' || name === '-h' || name === '--list') {
  usage();
  process.exit(name ? 0 : 1);
}

const tool = tools[name];
if (!tool) {
  console.error(`Unknown tool: ${name}\n`);
  usage();
  process.exit(1);
}

const packageDir = join(root, 'packages', name);
const entry = join(packageDir, tool.entry);
if (!existsSync(entry)) {
  console.error(tool.build
    ? `${name} is not built yet. Run "npm run build" in ${root} first.`
    : `Missing entry point: ${entry}`);
  process.exit(1);
}

const command = tool.python ? (process.platform === 'win32' ? 'python' : 'python3') : process.execPath;
// A bare --help goes to the CLI without the tool name, because those CLIs print usage only at the top level.
const helpOnly = args.length === 1 && (args[0] === '--help' || args[0] === '-h');
const result = spawnSync(command, [entry, ...(tool.sub && !helpOnly ? [name] : []), ...args], {
  cwd: process.cwd(),
  stdio: 'inherit',
});
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
