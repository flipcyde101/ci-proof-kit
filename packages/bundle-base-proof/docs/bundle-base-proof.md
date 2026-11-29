# bundle-base-proof

Checks a bundle's prerequisites and a separately requested comparison base against facts the receiver supplied.

## Input (saved JSON)
- `bundle`: `{ ref?, tip, prerequisites: [] }`. Ids must be full lowercase hex (40 or 64 chars).
- `requestedBase` (optional): the commit a test or review needs for comparison.
- `receiver.available` and `receiver.missing`: id arrays.
- `receiver.ancestry`: `{ ancestor, descendant, value }` records.

## Output
JSON with `status`, `summary`, `bundleImportable`, `prerequisites`, `requestedBase`, `findings`, `unknowns`, `conflicts`.
- `proven`: prerequisites and base available, ancestry confirmed.
- `base-missing`: bundle may import but the requested base is missing.
- `prerequisite-missing`: bundle cannot import.
- `base-not-ancestor`: base available but not an ancestor of the tip.
- `unknown`: facts absent. When a prerequisite fact is absent, `bundleImportable` is `null` and the summary says importability is unknown, never that the bundle imports, even alongside a base finding.
- `conflict`: contradictory facts, such as available and missing together.

Malformed input or short or ambiguous ids throw `TypeError`.

## Limitations
- Trusts the supplied facts and never inspects a repository or bundle file.
- Does not walk history. Ancestry must be given per pair.

## Command
`node tools/bundle-base-proof.mjs examples/bundle-base-proof.json` (once the shared CLI is wired; the module only exports `analyze`).
