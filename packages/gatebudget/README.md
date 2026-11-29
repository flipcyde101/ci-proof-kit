# GateBudget 0.1

Offline Node 24 capacity evaluation for prescribed test gates.

Run `node bin/gatebudget.js --input fixtures/demo.json` or `npm.cmd test`.
Supports `--help` and `--version`. Valid decisions exit 0, invalid input or usage exits 2, unexpected runtime failures exit 1. Input is strict UTF-8 JSON capped at 1 MiB. Diagnostics never echo rejected data.

Required roles are checkout, temp and cache. Map each to an explicit volume ID or null. Missing roles or measurements yield UNKNOWN unless another mapped volume proves a shortfall, which yields BLOCKED. Otherwise the gate FITS. Each volume is counted once; needed bytes equal reserve plus total incremental peak. Numeric measurements must be nonnegative safe integers and totals must remain safe.

The demo is a synthetic Pyrite-style snapshot using tiny byte values for readable arithmetic: 27 free, 26 reserve, 6 peak, 5 shortfall. It measures no live machine. Use distinct host and guest IDs; no WSL backing path is inferred. Live probes, suite execution, temp management and gate stamps are outside v0.1.

Parent coordinates independent review and mutation checks.
