# Expiring Evidence

Find open claims that lose their last available artifact inside the horizon; show regeneration reference.

Use Node 24. Run `node cli.mjs expiring-evidence --input examples/expiring-evidence.json --json`.

Input contract `{now,horizonSeconds,claims:[{id,open,artifactIds}],artifacts:[{id,expiresAt,rebuild}]}`

Run `node --test` for the package checks.
