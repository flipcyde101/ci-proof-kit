# ci-blocker-graph

Connects captured CI jobs to declared prerequisites and traces unavailable jobs
to the first evidenced blocker. Saved JSON only; no commands or network.

## Input

```json
{ "jobs": [ { "id": "unit", "state": "skipped", "needs": ["gate"],
              "skipReason": "optional" } ] }
```

`state`: `success`, `failure`, `skipped`, `not_captured`, `cancelled`,
`pending`, `action_required` (approval gate). Duplicate or untrimmed ids,
bad states, self needs, duplicate needs and cycles throw `TypeError`.

## Output

- `state`: `approval-blocked`, `failing`, `mixed`, `cancelled`, `in-progress`,
  `skipped-by-condition`, `clear` (only when nothing was skipped), or `unknown`
  (unexplained unavailable job, undeclared prerequisite, or `conflicts`: a job
  that ran while a prerequisite is undeclared or `not_captured`).
- `counts`: only `failure` jobs count as failures; approval gated upstream jobs
  explain downstream skipped jobs without adding failures.
- `roots`: `{id, kind, explains[]}` with kind `approval-gate`, `test-failure`,
  `cancelled` or `skip-condition`.
- `unexplained`, `undeclaredPrerequisites`, `failedJobs`, `summary`.

## Limitations

Only the first evidenced blocker (by `needs` order) is recorded per job. Pending
prerequisites are not treated as blockers. Needs naming undeclared jobs yield
`unknown`, not an error, even if the dependent is marked successful.

## Command

```
node --input-type=module -e "import {readFileSync as r} from 'node:fs'; import {analyze} from './tools/ci-blocker-graph.mjs'; console.log(JSON.stringify(analyze(JSON.parse(r('examples/ci-blocker-graph.json','utf8'))),null,2))"
node --test test/ci-blocker-graph.test.mjs
```
