# ci-artifact-wiring

Resolve supplied artifact producers and consumers by job and matrix cell.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs ci-artifact-wiring --input examples/ci-artifact-wiring.json --json
npm test
```

See [input and output](docs/ci-artifact-wiring.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
