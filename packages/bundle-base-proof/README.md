# bundle-base-proof

Check supplied bundle prerequisite availability separately from readiness for the requested comparison base.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs bundle-base-proof --input examples/bundle-base-proof.json --json
npm test
```

See [input and output](docs/bundle-base-proof.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
