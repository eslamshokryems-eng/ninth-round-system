# prod_compare — read-only schema/permission comparison (Challenges release, Phase 4)

Full description, expected output and how to read differences: [`docs/phase-1/20-production-comparison.md`](../../../docs/phase-1/20-production-comparison.md).

- `01`–`14_*.sql`: each one is a single read-only `SELECT` (environment, migration history, columns, constraints/
  indexes/triggers, functions, shared functions, shared function bodies, views, RLS/policies/buckets, table and column
  grants, function grants and default privileges, enums, Challenges presence/exposure, optional Gate A row counts).
- `compare.sh`: `lint` (offline), `run <label>` (the only command that connects; read-only transaction, needs
  `COMPARE_CONFIRM_READ_ONLY=yes`, and `COMPARE_ALLOW_PRODUCTION=yes` for the production project), `diff <a> <b>`
  and `repo-vs-db <label>` (offline).
- `.out/` (git-ignored) holds saved outputs.

Status: **never executed against a database.** Passed `bash -n` and `compare.sh lint` only. Production runs need the
owner's separate approval.
