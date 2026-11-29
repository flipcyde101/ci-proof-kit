# pack-entry-reach

Checks that literal `bin`, `main`, `types` and `exports` targets exist in a captured archive file list.
A missing `require` target fails even when the `import` target is present.

## Input (saved JSON)
- `manifest`: object with any of `main`, `types`, `bin` (string or map), `exports`.
- `archive.files`: array of path strings. A uniform `package/` prefix is stripped.
  A trailing `/` marks a directory entry. Only regular file entries count as reachable.

## Output
`{ status, targets[], counts, summary }`. Each target is `reachable`, `missing`,
`unsupported` (contains `*`) or `invalid` (not a string, absolute, escapes with `..`,
exports target without `./`, mixed subpath and condition keys).
Status: `invalid` > `fail` (any missing) > `unknown` (no targets or only unsupported) > `pass`.
A target naming a directory (`dist`, or `dist/`) is `missing` or `invalid`, never reachable.
Mixed prefixed and unprefixed paths, or a path listed as both file and directory, give `invalid`.

## Limitations
- Literal paths only. No wildcard expansion, no condition ranking, no symlink or content checks.
- Matching is exact; a case-only difference is reported as missing with a hint.
- Reads supplied JSON only. It never runs commands or touches the network.
- Malformed input shape throws `TypeError`.

## Command
```
node --input-type=module -e "import {readFileSync as r} from 'node:fs';import {analyze} from './tools/pack-entry-reach.mjs';console.log(JSON.stringify(analyze(JSON.parse(r('examples/pack-entry-reach.json','utf8'))),null,2))"
node --test test/pack-entry-reach.test.mjs
```
