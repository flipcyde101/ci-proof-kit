# ci-checkout-identity

Compare a PR head with the observed CI checkout and verify a merge ref against its supplied base.

Requires Node 24. Reads one explicit local JSON file.

## Usage

```sh
node cli.mjs --list
node cli.mjs ci-checkout-identity --input examples/ci-checkout-identity.json --json
npm test
```

See [input and output](docs/ci-checkout-identity.md) for the supported evidence and limitations.
A reported failure or unknown result is valid output. Check the verdict in the JSON.
