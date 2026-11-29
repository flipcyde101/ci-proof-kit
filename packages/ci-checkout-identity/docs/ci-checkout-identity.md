# ci-checkout-identity

Compares the displayed PR head, the observed checkout `HEAD` and supplied merge
parents from saved JSON. It runs no commands and contacts nothing.

## Input

```json
{ "displayedHead": "<40 hex>", "observedHead": "<40 hex>",
  "baseSha": "<40 hex, optional>", "mergeParents": ["<40 hex>", "<40 hex>"] }
```

SHAs must be full 40 character hex (case is normalized). Wrong types or short
SHAs throw `TypeError`.

## Output states

- `direct-head`: observed equals displayed head.
- `merge-ref`: two parents, one is the displayed head and the other equals the
  supplied `baseSha`. `mergeRef: true`.
- `merge-ref-unverified-base`: same parents but no `baseSha`. Flagged, `base: "unknown"`,
  `mergeRef: false`; not accepted as a valid merge ref.
- `merge-ref-base-mismatch`: displayed head is a parent but the other is not `baseSha`. Flagged.
- `descendant-commit`: single parent equal to displayed head. Flagged.
- `unrelated-head`: displayed head is not a parent. Flagged.
- `invalid`: contradictory evidence (duplicates, self parent, more than two parents, equal heads with parents). Flagged.
- `unknown`: a head is missing, or heads differ with no parent evidence.

Result also has `flagged`, `summary`, `reasons`, `evidence`.

## Limitations

Parents are trusted as supplied; ancestry beyond one level is not examined.

## Command

```
node --input-type=module -e "import {readFileSync as r} from 'node:fs'; import {analyze} from './tools/ci-checkout-identity.mjs'; console.log(JSON.stringify(analyze(JSON.parse(r('examples/ci-checkout-identity.json','utf8'))),null,2))"
node --test test/ci-checkout-identity.test.mjs
```
