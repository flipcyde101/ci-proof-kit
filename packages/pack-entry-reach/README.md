# pack-entry-reach

Check that literal package entry points target files in a captured archive.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs pack-entry-reach --input examples/pack-entry-reach.json --json
npm test
```

See [input and output](docs/pack-entry-reach.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
