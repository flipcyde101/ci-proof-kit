# gitlink-readback

Compares gitlinks recorded in a supplied Git tree with observed nested `HEAD` values, for an explicit scope of paths. Nested submodules use full paths from the root (for example `ghostty/vendor/x`) and are covered by a scope prefix.

Input JSON:
- `scope`: `{paths:[...]}`, non-empty; each path matches itself and everything below it
- `parent`: `{expected_commit, observed_head}` (`observed_head` may be null if not read)
- `expected`: `[{path, commit}]` gitlinks from the tree
- `observed`: `[{path, head}]` nested HEAD values read back

IDs must be full lowercase hex. Paths must be normalized relative posix paths. Anything else throws `TypeError`.

Output `state`:
- `pass`: parent matches and every in-scope gitlink matches its observed HEAD.
- `fail`: parent differs, any gitlink mismatches, or an in-scope HEAD was observed with no gitlink. A correct parent with a wrong Ghostty gitlink fails.
- `unknown`: parent not observed, a gitlink not observed, or a scope path has no gitlink.
- `invalid`: the same path is given conflicting values.

Output also lists `match`, `mismatch`, `missing`, `unexpected`, `out_of_scope` and a `summary`.

Limitations: reads nothing from disk or git itself; out-of-scope gitlinks are listed but not judged. Dirty working trees and submodule URLs are not checked.

Command: the integration CLI passes parsed JSON to `analyze` in `tools/gitlink-readback.mjs`; sample input is `examples/gitlink-readback.json`.
