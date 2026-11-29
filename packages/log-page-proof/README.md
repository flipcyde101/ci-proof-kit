# log-page-proof

Check captured log pagination, time window and expected record IDs for incomplete exports.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs log-page-proof --input examples/log-page-proof.json --json
npm test
```

See [input and output](docs/log-page-proof.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
