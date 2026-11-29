# dependency-artifact-shape

Compare supported package manifest fields against normalized metadata from a supplied artifact.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs dependency-artifact-shape --input examples/dependency-artifact-shape.json --json
npm test
```

See [input and output](docs/dependency-artifact-shape.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
