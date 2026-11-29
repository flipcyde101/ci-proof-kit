# Test Matrix Picker

Keep mandatory cases, then greedily cover explicit axis obligations with reproducible tie-breaks; list uncovered obligations.

Use Node 24. Run `node cli.mjs test-matrix-picker --input examples/test-matrix-picker.json --json`.

Input contract `{cases:[{id,axes,seconds}],required:[string],obligations:[object]}`

Run `node --test` for the package checks.
