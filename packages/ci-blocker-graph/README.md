# ci-blocker-graph

Trace captured CI jobs to evidenced prerequisites, approval gates and failures.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs ci-blocker-graph --input examples/ci-blocker-graph.json --json
npm test
```

See [input and output](docs/ci-blocker-graph.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
