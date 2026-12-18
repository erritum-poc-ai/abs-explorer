# Read-only defensive code and configuration review

`tools/defensive-review.mjs` (`pnpm review:defensive`) provides a local, read-only defensive review assistant that supplements the [existing security checks](security.md) without requiring a paid GitHub Copilot plan on GitHub Free. It inspects maintainer-selected PR diffs or local git diffs, checked-in GitHub Actions workflows, and checked-in Cloudflare Worker configuration, and prepares a redacted verification checklist for human triage. It does not inspect live Cloudflare settings, certify a release, or replace the optional independent assessment in [#185](https://github.com/erritum-poc-ai/abs-explorer/issues/185).

## Permissions and limitations

- **Read-only access and zero secrets:** The deterministic mode runs offline or via read-only `gh pr view` / `gh pr diff` calls with no deployment credentials, Cloudflare tokens, or repository write operations. It never modifies files, posts comments, or probes live endpoints.
- **Untrusted-input framing and redaction:** PR titles, branch names, file paths, comments, and diff text are treated as untrusted data. Bidirectional/control characters are stripped and common token/key shapes are redacted before any report or optional prompt is produced.
- **Checked-in scope only:** Static diff review cannot establish live Cloudflare Access policies, GitHub environment protections, or runtime secret scopes; those items are surfaced as `Scope limit` entries for private owner verification.
- **Optional LLM mode (`--openrouter`):** Off by default. Only when `--openrouter` is explicitly passed alongside `OPENROUTER_API_KEY` is the bounded, redacted diff sent to OpenRouter with `.github/copilot-instructions.md` defensive constraints. Never pass raw credentials or unredacted scanner output.
- **Optional hosted GitHub Copilot code review:** Requires a paid Copilot plan (unavailable on the `erritum-poc-ai` GitHub Free plan). If a Copilot plan is ever enabled later, confirm automatic reviews, Copilot approvals, and MCP tools for code review are off on a trusted same-repository PR before requesting `@copilot`.

## Usage

```sh
# Inspect a maintainer-selected PR (read-only)
pnpm review:defensive -- --pr 183

# Inspect a local branch diff against main
pnpm review:defensive -- --base origin/main --head HEAD

# Inspect a saved diff file or emit JSON
pnpm review:defensive -- --diff-file path/to/change.diff --json
```

## Dry run: staging workflow change in PR #183

Executed `node tools/defensive-review.mjs --pr 183` against [PR #183](https://github.com/erritum-poc-ai/abs-explorer/pull/183) (`4b050925c5bef49295193c162c238b8328393866`, 6 files):

| Severity | Location | Evidence | Defensive fix or next check |
| --- | --- | --- | --- |
| High | `.github/workflows/staging-dast.yml:11` | Added privileged workflow trigger `workflow_run:`. | Avoid `pull_request_target` or privileged `workflow_run` on untrusted PR contexts; if required, isolate checkout and drop write permissions. |

### Redacted human verification checklist produced

- Verify all existing CI gates (`format:check`, `typecheck`, `lint`, `security:secrets`, `security:audit`, `test`, `build`) pass on the reviewed commit.
- Confirm no sensitive evidence, raw scanner output, or credentials are pasted into public PR comments.
- Inspect workflow triggers, job-level `permissions:`, and referenced environment protections for `.github/workflows/staging-dast.yml` (and verify the `staging-monitor` environment Access policy and credential scope privately).
