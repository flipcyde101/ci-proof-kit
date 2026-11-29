# README Rehearsal

Compare opted-in marked shell examples against explicit local execution receipts and mark missing evidence unrun. Provide an optional fixed allowlist runner for harmless Node version/help checks in scratch only.

Use Node 24. Run `node cli.mjs readme-rehearsal --input examples/readme-rehearsal.json --json`.

Input contract `{markdown,observations:[{id,command,exit,output}],expected:[{id,contains}]}`

Run `node --test` for the package checks.
