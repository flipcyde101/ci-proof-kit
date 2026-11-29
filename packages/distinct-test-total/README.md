# distinct-test-total

Deduplicate stable test IDs across comparable runs and keep count-only runs separate.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs distinct-test-total --input examples/distinct-test-total.json --json
npm test
```

See [input and output](docs/distinct-test-total.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
