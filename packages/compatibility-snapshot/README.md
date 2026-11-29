# Compatibility Snapshot

Compare observed public flags, exit codes, and JSON field types, separating breaking and additive changes.

Use Node 24. Run `node cli.mjs compatibility-snapshot --input examples/compatibility-snapshot.json --json`.

Input contract `{before:{flags,exitCodes,fields},after:{flags,exitCodes,fields}}`

Run `node --test` for the package checks.
