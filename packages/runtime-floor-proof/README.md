# runtime-floor-proof

Check the exact declared Node version floor and captured versions against supplied dependency ranges.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs runtime-floor-proof --input examples/runtime-floor-proof.json --json
npm test
```

See [input and output](docs/runtime-floor-proof.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
