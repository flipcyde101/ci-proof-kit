# test-collection-receipt

Compares a pinned list of required test IDs with a saved collection list, so a green exit code cannot hide a missing test.

## Input (JSON object)
- `required`: non-empty array of unique test ID strings (trimmed, non-empty).
- `collected`: array of collected IDs, or absent/null if no list was captured.
- `exitCode`: optional integer from the run.
- `collectedCount`: optional integer the runner claimed; must equal `collected.length`.
- `scope`: optional label.

## Output
`state`, `summary`, `requiredCount`, `collectedCount`, `missing`, `extra`, `duplicateRequired`, `duplicateCollected`, `flags`, `exitCode`.

States:
- `complete`: every required ID was collected.
- `missing`: one or more required IDs absent. With exit 0 the flag `exit-zero-masks-missing` is set.
- `unknown`: no collection list supplied.
- `invalid`: duplicate required IDs, a `collectedCount` that conflicts with the list, or duplicate collected IDs when nothing is missing (ambiguous evidence, never `complete`).
- Duplicate collected IDs alongside missing IDs stay `missing`; both lists are kept and flag `duplicate-collected-ids` is set.

## Limitations
- Exact string match only; no normalization of IDs (case, path style, parametrization).
- Extra collected IDs are reported, not judged.
- Reads the supplied JSON only; it never runs tests or commands.
- Malformed input (wrong types, empty or untrimmed IDs, empty `required`) throws TypeError.

## Command
The coordinator wires the CLI. Library use:
`import { analyze } from './tools/test-collection-receipt.mjs'; analyze(JSON.parse(text))`
Example input: `examples/test-collection-receipt.json` (9 required, 8 collected, exit 0).
