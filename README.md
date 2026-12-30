![ci-proof-kit by CydeWork Labs. Check what CI proved.](docs/cover.webp)

**Did the full suite pass on the exact commit you are about to merge?** A green check can cover a subset of tests or a different revision. The 21 local tools in ci-proof-kit help you check the revision, scope, failures, counts, artifacts and budgets behind a CI report.

## Check a sample pull request

Run the included example with Node 24.

```bash
git clone https://github.com/flipcyde101/ci-proof-kit.git
cd ci-proof-kit
npm install
node bin/ci-proof-kit.mjs evidencefit --input packages/evidencefit/fixtures/ci.json
```

Find `unit-both` in the JSON output. The result is `ESTABLISHED` because `cloud-build:cb1` and `github-actions:a1` cover the required tests on the matching revision. Another passing run, `github-actions:a5`, ran only three selected tests. It cannot support the full-suite claim.

[Inspect the synthetic inputs](packages/evidencefit/fixtures/ci.json) or run `node bin/ci-proof-kit.mjs --list` to see the other checks.

Run any tool as `node bin/ci-proof-kit.mjs <tool> [args]`, or `npm link` once to get a global `ci-proof-kit` command. Each tool also supports `--help`.

## Tools

| Tool | What it does | Try it |
|---|---|---|
| **evidencefit** | Check whether test receipts cover the exact revision, environment, scenario, and any same-run requirement for a verification claim | `ci-proof-kit evidencefit --input packages/evidencefit/fixtures/ci.json` |
| **first-failure** | Return earliest supported failure with source lines, excerpt, and attribution or unknown | `ci-proof-kit first-failure --input packages/first-failure/examples/first-failure.json --json` |
| **last-green-delta** | Select most recent comparable lane and list changed evidence fields separately | `ci-proof-kit last-green-delta --input packages/last-green-delta/examples/last-green-delta.json --json` |
| **ci-blocker-graph** | Trace captured CI jobs to evidenced prerequisites, approval gates and failures | `ci-proof-kit ci-blocker-graph --input packages/ci-blocker-graph/examples/ci-blocker-graph.json --json` |
| **ci-checkout-identity** | Compare a PR head with the observed CI checkout and verify a merge ref against its supplied base | `ci-proof-kit ci-checkout-identity --input packages/ci-checkout-identity/examples/ci-checkout-identity.json --json` |
| **ci-artifact-wiring** | Resolve supplied artifact producers and consumers by job and matrix cell | `ci-proof-kit ci-artifact-wiring --input packages/ci-artifact-wiring/examples/ci-artifact-wiring.json --json` |
| **test-collection-receipt** | Compare a pinned test list with observed collection and identify missing or duplicate tests | `ci-proof-kit test-collection-receipt --input packages/test-collection-receipt/examples/test-collection-receipt.json --json` |
| **distinct-test-total** | Deduplicate stable test IDs across comparable runs and keep count-only runs separate | `ci-proof-kit distinct-test-total --input packages/distinct-test-total/examples/distinct-test-total.json --json` |
| **test-matrix-picker** | Keep mandatory cases, then greedily cover explicit axis obligations with reproducible tie-breaks; list uncovered obligations | `ci-proof-kit test-matrix-picker --input packages/test-matrix-picker/examples/test-matrix-picker.json --json` |
| **check-order-tuner** | Propose a stable dependency-valid order prioritizing observed cheap failures; retain all check IDs | `ci-proof-kit check-order-tuner --input packages/check-order-tuner/examples/check-order-tuner.json --json` |
| **compatibility-snapshot** | Compare observed public flags, exit codes, and JSON field types, separating breaking and additive changes | `ci-proof-kit compatibility-snapshot --input packages/compatibility-snapshot/examples/compatibility-snapshot.json --json` |
| **readme-rehearsal** | Compare opted-in marked shell examples against explicit local execution receipts and mark missing evidence unrun | `ci-proof-kit readme-rehearsal --input packages/readme-rehearsal/examples/readme-rehearsal.json --json` |
| **gatebudget** | Decide whether a prescribed test gate fits measured free space, reserve, and peak usage for the checkout, temp, and cache volumes | `ci-proof-kit gatebudget --input packages/gatebudget/fixtures/demo.json` |
| **log-page-proof** | Check captured log pagination, time window and expected record IDs for incomplete exports | `ci-proof-kit log-page-proof --input packages/log-page-proof/examples/log-page-proof.json --json` |
| **runtime-floor-proof** | Check the exact declared Node version floor and captured versions against supplied dependency ranges | `ci-proof-kit runtime-floor-proof --input packages/runtime-floor-proof/examples/runtime-floor-proof.json --json` |
| **pack-entry-reach** | Check that literal package entry points target files in a captured archive | `ci-proof-kit pack-entry-reach --input packages/pack-entry-reach/examples/pack-entry-reach.json --json` |
| **dependency-artifact-shape** | Compare supported package manifest fields against normalized metadata from a supplied artifact | `ci-proof-kit dependency-artifact-shape --input packages/dependency-artifact-shape/examples/dependency-artifact-shape.json --json` |
| **bundle-base-proof** | Check supplied bundle prerequisite availability separately from readiness for the requested comparison base | `ci-proof-kit bundle-base-proof --input packages/bundle-base-proof/examples/bundle-base-proof.json --json` |
| **gitlink-readback** | Compare supplied Git submodule pointers with observed nested checkout revisions | `ci-proof-kit gitlink-readback --input packages/gitlink-readback/examples/gitlink-readback.json --json` |
| **artifact-freshness-check** | Assess generation evidence on each path independent of whether bytes changed | `ci-proof-kit artifact-freshness-check --input packages/artifact-freshness-check/examples/artifact-freshness-check.json --json` |
| **expiring-evidence** | Find open claims that lose their last available artifact inside the horizon; show regeneration reference | `ci-proof-kit expiring-evidence --input packages/expiring-evidence/examples/expiring-evidence.json --json` |

Every command in the "Try it" column was run from the repository root before publishing. Fixture-based tools read a JSON file and usually exit `0` pass, `1` fail, `2` unknown or inconclusive, and `3` or higher for invalid input or internal errors, so they drop into CI.

## Related tools

These have their own repositories:

- [killdiff](https://github.com/flipcyde101/killdiff): Zero-config polyglot diff-only mutation tester catching hollow AI-generated tests in seconds (CLI, stdio MCP server, and GitHub Action)

## Layout and tests

Each tool lives in `packages/<tool>` with its own README and tests. `npm test` runs all of them (233 tests). CI runs the build and tests on Ubuntu and Windows.

The tools were developed in separate repositories, which keep their full history. `SOURCES.json` lists the exact commit each package was imported from.

## License

MIT
