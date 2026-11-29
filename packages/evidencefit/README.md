# EvidenceFit v0.1

Offline synthetic receipt evaluation using Node 24 and no dependencies.

Run `node bin/evidencefit.js --input fixtures/demo.json` or `node --test`.
Two receipt sets, demo and insufficient, include expected JSON outputs.

Only exact revision, environment and scenario PASS receipts satisfy requirements.
Same-run claims require a nonempty common run ID. Missing predicates are returned
as environment/scenario objects. Evidence IDs include relevant PASS and FAIL
receipts, including partial coverage. Conflicting PASS and FAIL receipts for the
same predicate and run take precedence. UNKNOWN and SKIPPED do not establish claims.
For partial same-run coverage, the most complete run is selected, with run ID
order breaking ties. A FAIL without a matching PASS remains INSUFFICIENT.

Inputs require schemaVersion 1 and are limited to 1 MiB of valid UTF-8 JSON.
Exit codes: 0 valid evaluation, 2 invalid input or usage, 1 unexpected evaluation
failure. Diagnostics are static and never echo rejected input. Help and version
are textual; evaluations produce one JSON object and a final newline.

## Optional normalized CI evidence (C2)

Optional top-level fields, used only by claims that set
`ci:{prUrl,tree}` (canonical `https://github.com/<owner>/<repo>/pull/<n>`; the
claim `revision` and `tree` must be full lowercase hex, 40 or 64 chars):

- `prpulse`: the PRPulse Actions outer object `{schemaVersion:1,provider:'github-actions',pr:{url,repo,number,evidenceHead,currentHead,currentness},exactHeadTested,evidence:[...]}`.
- `cloudBuild`: the `lab-list --json` plain array of normalized rows (the older `{schemaVersion:1,results:[...]}` wrapper is also accepted).
- `treeWitnesses`: `[{id,commit,tree}]`.

Scopes on both producers are `{profile,runner,namedFiles,commandSha256,fingerprint,selection?}`.
The scope fingerprint is the scope identity. No raw CI logs or receipts are read.
Claims without `ci` behave exactly as before and output no `ci` key.

A row is exact-head evidence only when all hold. Actions: outer provider, PR
url, repo and number equal the claim PR; outer evidenceHead and currentHead equal
the claim revision; outer currentness is `CURRENT` (assumed enum value) and outer
exactHeadTested is true; the row repo, number and prUrl equal the claim PR; row
relation is EXACT_HEAD, exactHeadTested is true and headCommit, commit and
testedCommit equal the revision; and exactly one witness has the row id, the
revision and the claim tree. Cloud Build: repo and number equal the claim PR,
commit and testedCommit equal the revision, tree equals the claim tree and
sourceVerified is true. For both, any witness giving a different tree for the
claimed commit disqualifies the row. Equal head on a different PR therefore never
establishes. Every other row, including any non EXACT_HEAD relation with a valid
mergeWitness, is listed as ASSOCIATED and produces no receipt.

Exact rows become receipts with environment `github-actions` or `cloud-build` and
scenario equal to the scope fingerprint. `:selected` is appended for passScope
SELECTED_ONLY (Cloud Build: named files or a selection), so a selected-scope pass
never satisfies a full-scope requirement and nothing is promoted. runId is
`runId:runAttempt` (Cloud Build: buildId), so attempts stay separate and a failed
attempt still blocks establishment. Actions rows with latestForScope false are
SUPERSEDED and not counted.

On a claim with `ci`, generic `receipts` in the reserved environments
`github-actions` and `cloud-build` are ignored; those environments are satisfied
only by exact normalized rows bound to the claim PR and tree. Claims without `ci`
are unchanged. A PASS is withheld (UNKNOWN) when the evidence contradicts it:
Actions providerConclusion not `success` (`provider-conclusion-conflict`), a
nonnull failureStage (`failure-stage-conflict`), or counts with failed other
than 0 or tests not a positive integer (`counts-conflict`); the same failureStage
and counts rules apply to Cloud Build.

Status: skipped is SKIPPED (exact rows keep a receipt). A source or setup failure
(failureStage or a non-success source/setup stage) is ASSOCIATED with UNKNOWN
native result and no receipt. providerStatus other than `completed` is UNKNOWN
(`incomplete`). testStatus FAIL is FAIL. PASS needs testStatus PASS, stages
source, setup and test all `success` (assumed value), a nonempty list of
integer native exits that are all 0 and, for Actions, passScope FULL_SUITE or
SELECTED_ONLY; Cloud Build also needs buildStatus SUCCESS. Otherwise UNKNOWN with
reason `stage-not-success`, `missing-native-exit`, `unsupported-pass-scope` or
`build-not-success`. Per claim, `ci.rows` keeps provenance for every row: ids,
URLs, run attempt, request ids, commits, tree, stages, counts when present,
native exits, scope, passScope, finishedAt, use, status and reason.

Synthetic local tests do not establish live provider or platform behavior.
Mutation testing, independent review and cloud qualification belong to parent.
