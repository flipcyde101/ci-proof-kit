# First Failure

Return earliest supported failure with source lines, excerpt, and attribution or unknown. Parse a bounded JUnit subset and reject unsafe XML declarations.

Use Node 24. Run `node cli.mjs first-failure --input examples/first-failure.json --json`.

Input contract `{format:'log'|'junit',text,maxExcerptLines?}`

Run `node --test` for the package checks.
