# test-collection-receipt

Compare a pinned test list with observed collection and identify missing or duplicate tests.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs test-collection-receipt --input examples/test-collection-receipt.json --json
npm test
```

See [input and output](docs/test-collection-receipt.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
