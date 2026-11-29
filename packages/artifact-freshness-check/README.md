# Artifact Freshness Check

Assess generation evidence on each path independent of whether bytes changed.

Use Node 24. Run `node cli.mjs artifact-freshness-check --input examples/artifact-freshness-check.json --json`.

Input contract `{run:{id,startedAt},artifacts:[{path,digest,previousDigest,producedAt,runId}]}`

Run `node --test` for the package checks.
