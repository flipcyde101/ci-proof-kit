# log-page-proof

Checks a saved log export for page-chain, query-window and record-ID completeness. It reads supplied JSON only and never runs commands or contacts anything.

## Input
- `query`: `{start, end}` ISO timestamps, start not after end.
- `firstToken`: token of the first page.
- `pages`: `[{token, next|null, terminal?, records:[{id, time}]}]`. Tokens must be unique.
- `expectedRecordIds` (optional): unique IDs the export should contain.

## Output
`{status, summary, chain, terminalReached, terminalMarkerOutsideChain, orphanPages, missingRecordIds, unexpectedRecordIds, recordCount, reasons}`

States:
- `complete`: chain reaches a terminal page, all expected IDs present, nothing extra.
- `incomplete`: missing page, no terminal marker, orphan pages or missing IDs.
- `conflict`: cycle, duplicate or out-of-window or unexpected records, terminal page with a next token.
- `unknown`: chain intact but no expected IDs supplied.

A terminal marker on a page the chain never reaches does not count.

## Limitations
No clock or ordering checks beyond the window. Records are matched by exact ID. Malformed input throws `TypeError`.

## Command
Run through the toolkit CLI once registered; the module exports `analyze(input)`. Example: `examples/log-page-proof.json` (missing page p2, so incomplete).
