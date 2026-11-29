# distinct-test-total

Unions known test IDs across comparable invocations so overlapping focused and full runs are not double counted. Count-only runs stay separate.

## Input (JSON object)
`invocations`: non-empty array of objects, each with:
- `id`: unique invocation name.
- `suite`: label. Without `identity` it is the comparability key.
- `identity`: optional run identity (for example repo revision plus runtime). Runs sharing it are unioned across suite labels.
- `tests`: array of test ID strings, or `idRange` `{prefix, from, to}` (inclusive, IDs like `case-0001`). Not both.
- `reportedCount`: optional integer; must equal the ID count when IDs are given. Alone, it makes a count-only run.

## Output
`state`, `summary`, `distinctKnownTotal`, `combinedTotalReason`, `groupTotals`, `bySuite`, `overlappingIds`, `countOnlyRuns`, `invalidInvocations`.

States: `total` (one group, all runs have IDs), `partial` (count-only runs, or several groups so the combined total is null), `unknown` (no ID evidence), `invalid` (duplicate invocation id, duplicate IDs in a run, count/ID conflict; those runs are excluded).

## Identity boundaries
- One group = same `identity`, or no identity and same `suite` label.
- Different identities (revisions, runtimes) or a missing identity are never merged. With more than one group, `distinctKnownTotal` is null, `groupTotals` and `bySuite` stay intact, and IDs seen in several groups are listed in `overlappingIds`.
- Matching is exact string equality; IDs must be stable within an identity.

## Limitations
Count-only numbers are never added. Reads supplied JSON only. Malformed input throws TypeError.

## Command
The coordinator wires the CLI. Library: `analyze(JSON.parse(text))` from `tools/distinct-test-total.mjs`.
Example: `examples/distinct-test-total.json` (57 focused within 545 gives 545).
