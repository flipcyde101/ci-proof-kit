# runtime-floor-proof

Flags a support gap at the declared minimum Node version that a newer passing runtime can hide.

## Input (saved JSON)
- `declared.node`: range string such as `>=20`, `>=18 <25`, `^18 || >=22`.
- `testedVersions`: exact `x.y.z` strings actually tested.
- `lowestTested` (optional): must equal the minimum of `testedVersions`.
- `dependencies`: array of `{ name, engines, added? }` with the resolved `engines.node` range.

## Output
JSON with `status`, `summary`, `declaredFloor`, `lowestTested`, `verifiedCapturedCount`, `verifiedCapturedVersions`, `excludedCapturedVersions`, `floorEvidence`, `findings`, `unknowns`, `conflicts`, `dependencies`. (`verifiedCapturedCount` is `null` and `verifiedCapturedVersions` is `[]` when `status` is `gap`, `conflict`, or `unknown`.)
- `gap`: a dependency range excludes the exact declared floor or a captured tested version, or the exact declared floor is not among the captured samples (20.11.0, or 18.0.0 plus 24.0.0, does not prove 20.0.0).
- `sampled-versions-and-floor-verified`: the exact declared floor is itself a captured tested version (or the supplied `lowestTested` when no list is given), and no dependency range excludes the floor or a captured version. `notChecked` lists what this does not cover: interior versions, windows and upper bounds. It is not a universal proof.
- `unknown`: missing engines, no tested versions, or a range outside the subset.
- `conflict`: `lowestTested` disagrees with `testedVersions`.

Malformed input throws `TypeError`.

## Limitations
- Range subset: `||` clauses, space-joined `>= > <= < = ^ ~` comparators, bare and `x` versions. `^0.x`, prerelease, hyphen ranges and `>= 20` with a space are unknown.
- V1 checks the declared floor and captured versions only, not a universal interval proof.
- Transitive resolution must be supplied by the caller. Never runs commands or reads the network.

## Command
`node tools/runtime-floor-proof.mjs examples/runtime-floor-proof.json` (once the shared CLI is wired; the module only exports `analyze`).
