# Check Order Tuner

Propose a stable dependency-valid order prioritizing observed cheap failures; retain all check IDs.

Use Node 24. Run `node cli.mjs check-order-tuner --input examples/check-order-tuner.json --json`.

Input contract `{checks:[{id,durationSeconds,failures,observedRuns,requires:[string]}]}`

Run `node --test` for the package checks.
