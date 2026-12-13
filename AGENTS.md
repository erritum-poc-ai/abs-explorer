# Notes for AI agents (T3 Code and others)

## Account email change (2026-12-13)

The repository owner's default GitHub email address was changed. Do not write the new address into this public repository, commits, issues or PRs.

Please check, and report anything that needs the owner's action:

- **Commit identity:** commit with the GitHub noreply address (`61346127+erritum@users.noreply.github.com`), not a personal address. Confirm `git config user.email` in your worktree before committing.
- **Cloudflare Access:** the `abs-explorer-staging allowlist` policy contains a single named email, and the Cloudflare account signs in through GitHub SSO. The owner's account email in Cloudflare is unchanged and is not being changed. Do not edit the allowlist or account email yourself. Confirm signed-out requests still redirect to Cloudflare Access and that the staging monitor (service token) still passes. Do not add Bypass rules, domain-wide or "everyone" policies.
- **Notifications:** workflow failure and credential-expiry alerts go to the owner's GitHub notification email. Treat a red run as not proof of delivery; ask the owner to confirm the next alert arrives.
- **Docs and evidence:** `docs/staging.md` and `docs/evidence/*` keep the allowlisted address redacted. Keep it that way.
- **Anything else** that references an old address (CODEOWNERS, bot or App contact emails, Cloudflare account email): flag to the owner rather than guessing.
