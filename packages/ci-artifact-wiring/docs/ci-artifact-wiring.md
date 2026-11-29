# ci-artifact-wiring

Resolves artifact producers for each consumer matrix cell in a saved workflow export. It reads supplied JSON only and never runs commands or contacts anything.

## Input
- `jobs`: `[{id, needs?:[jobId], cells:[{id, uploads?:[{name}], downloads?:[{name, producer?, producerCell?}]}]}]`.
- Job IDs unique; cell IDs unique within a job; `needs` must name known jobs.
- `producerCell` requires `producer`. A job without a matrix uses one cell, for example `default`.

## Output
`{status, summary, consumers:[{consumer, name, state, producers}], collisions:[{name, producers}]}`

Consumer states: `resolved` (one producer in the needs closure), `ambiguous` (several), `unordered` (producer exists but is not upstream), `missing`.

Overall: `broken` (any missing or unordered), `ambiguous` (any ambiguous consumer or duplicate upload name), `wired`, `unknown` (no consumers).

## Limitations
Names match exactly. Only explicit `needs` give ordering, transitively. No expression or wildcard evaluation. Malformed input throws `TypeError`.

## Command
Run through the toolkit CLI once registered; the module exports `analyze(input)`. Example: `examples/ci-artifact-wiring.json` (Linux and Windows both publish `results`, so ambiguous).
