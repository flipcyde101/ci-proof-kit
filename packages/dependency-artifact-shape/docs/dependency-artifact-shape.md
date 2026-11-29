# dependency-artifact-shape

Compares a small allowlist of raw manifest fields with a supplied normalized metadata record.
A string `bin` and its equivalent `{ name: path }` mapping agree; a changed executable path fails.

## Input (saved JSON)
- `raw`: manifest fields from the shipped archive.
- `normalized`: metadata record from the registry or a normalizer.
- `fields` (optional): unique subset of `name, version, main, types, type, license, bin, dependencies`.

## Output
`{ status, fields[], summary }`. Field states: `match`, `mismatch`, `missing-in-raw`,
`missing-in-normalized`, `absent` (both lack it), `unknown`, `invalid`.
Status: `invalid` > `fail` (mismatch or one-sided field) > `unknown` > `pass`.
A string `bin` takes its command name from the package name (scope removed). If raw and
normalized names disagree, that field is `unknown`. Path values drop a leading `./`.

## Limitations
- Only allowlisted fields are compared; `dependencies` compares exact range strings.
- No version-range semantics, no `exports` comparison, no registry lookups.
- Reads supplied JSON only. It never runs commands or touches the network.
- Malformed input shape or unknown `fields` entries throw `TypeError`.

## Command
```
node --input-type=module -e "import {readFileSync as r} from 'node:fs';import {analyze} from './tools/dependency-artifact-shape.mjs';console.log(JSON.stringify(analyze(JSON.parse(r('examples/dependency-artifact-shape.json','utf8'))),null,2))"
node --test test/dependency-artifact-shape.test.mjs
```
