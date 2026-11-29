# gitlink-readback

Compare supplied Git submodule pointers with observed nested checkout revisions.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs gitlink-readback --input examples/gitlink-readback.json --json
npm test
```

See [input and output](docs/gitlink-readback.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
