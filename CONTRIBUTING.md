# Contributing

## Branch names

Create a separate branch for each change, starting from the latest `origin/main`:

| Purpose | Prefix | Example |
| --- | --- | --- |
| New functionality | `feat/` | `feat/42-add-topic-filters` |
| Maintenance | `chore/` | `chore/update-dependencies` |
| Bug fix | `bug/` | `bug/3-fix-year-selection` |

After the prefix, use lowercase letters and digits in words separated by single hyphens. Include an issue number when useful; it is optional. Extra slashes, underscores, spaces, uppercase letters and leading, trailing or repeated hyphens are not allowed. The rule applies to all pull requests targeting `main`, including bot and fork branches. Pull requests targeting other branches are not checked by this workflow.

The **Branch name** GitHub Actions check validates the pull request's source branch. To check a name locally, set `BRANCH_NAME` and run `node tools/validate-branch-name.mjs`:

```powershell
$env:BRANCH_NAME = 'bug/3-fix-year-selection'
node tools/validate-branch-name.mjs
```

If a branch name fails, create a correctly named branch from the same commits and open a new pull request for it; do not force-push or delete a shared branch without coordinating with its owner.

### Make the check mandatory on GitHub

The workflow reports failures, but a failure alone does not prevent merging. After this workflow is merged into the default branch and has run on a pull request, a repository administrator should configure a branch protection rule or ruleset for `main`:

1. Require changes to come through a pull request.
2. Require the **Branch name** and CI **verify** status checks to pass before merging. Select the checks produced by GitHub Actions. Require branches to be up to date before merging if the team wants GitHub to enforce that as well.
3. Decide whether administrators or other designated roles may bypass the rule. If bypass is allowed, the check is not absolute for those users.

The naming workflow uses `pull_request` with read-only permissions, so it runs under the default public-repository Actions policy. It checks out the base commit to run the validator. Review workflow changes before merging; pull requests can change the workflow definition itself. The merge queue event reports the required check for a queue candidate after individual pull requests have been checked. This is a naming convention check, not a substitute for review or security controls.

## Working in parallel

Give each agent or person their **own branch and worktree**. Agree on task ownership and avoid editing the same files simultaneously where practical. Never have two agents committing to the same branch or working directory at once.

To create an independent worktree from the latest remote `main`, from the repository root:

```sh
git fetch origin
git worktree add -b feat/42-add-topic-filters ../explorer-42 origin/main
```

Alternatively, create a T3 Code thread in its own worktree based on `origin/main`. Install dependencies in each worktree as needed. Do not assume its local `main` is current just because another agent merged a pull request.

While working, commit or otherwise safely preserve your changes before synchronising. From **your feature, chore or bug worktree**, bring in the latest remote `main` and test the result:

```sh
git status
git fetch origin
git merge origin/main
# Resolve any conflicts, then run the checks below.
git push origin HEAD
```

If there are conflicts, resolve them deliberately or use `git merge --abort` to return to the pre-merge state. Coordinate overlapping changes with the other agent. Merging `main` avoids rewriting a shared branch's history; do not rebase or force-push a branch others may use without agreeing on it first.

After a pull request merges, other active branches should fetch and merge `origin/main` before their own merge. To update the local `main` in the worktree where it is checked out, ensure it is clean and use `git pull --ff-only origin main`. A local branch does not update automatically when its pull request merges.

## Coding standards

Use the [Google TypeScript](https://google.github.io/styleguide/tsguide.html) and [JavaScript](https://google.github.io/styleguide/jsguide.html) guides as references; use the [HTML/CSS guide](https://google.github.io/styleguide/htmlcssguide.html) when relevant. This is a selected, Google-inspired baseline, **not** a claim of complete compliance or Google endorsement.

### Automated checks

- Prettier enforces two-space indentation, semicolons, single-quoted JS/TS strings, trailing commas, LF line endings and a 100-column formatting target. `pnpm format:check` is non-mutating; `pnpm format:fix` writes formatting changes. Prettier may exceed the target for unbreakable text and formats JSX attributes with double quotes and JSON with double quotes. Expo/React JSX and Prettier's choices are deliberate exceptions to the guides.
- `pnpm lint` runs ESLint on JavaScript and Oxlint with the TypeScript 7 backend on TypeScript. The selected `eslint-plugin-security` rules still run on both JavaScript and TypeScript, with TypeScript regression tests for all six rules. Type-aware `no-floating-promises` and `no-misused-promises` run on TS/TSX; explicitly handle rejections, and use `void` only when deliberately discarding a promise and its failure is handled. `pnpm lint:fix` runs both linters' automatic fixes; review the diff.
- `pnpm typecheck` uses the strict root TypeScript configuration. Avoid `any`, validate external inputs and use `unknown` plus narrowing where needed. Do not add broad lint suppressions; document narrowly justified exceptions.
- Prettier checks supported handwritten TS/TSX, JS/MJS, JSON and YAML files, including workflows and configs. ESLint checks handwritten JS/MJS and TS/TSX; JSON/YAML receive formatting but not ESLint checks. `node_modules`, `.expo`, build output, coverage, lockfiles and committed ABS snapshots are excluded from formatting. Markdown is reviewed separately; `.prettierignore` lists exclusions. Generated data and lockfiles should be updated by their tools, not reformatted. Native Kotlin/Swift code is not currently present and would need its own tooling.

### Review-only guidance

Use descriptive names: PascalCase for React components and their files, lowerCamelCase for variables/functions, lower-case kebab-case for non-component modules, and `.web`/native suffixes for platform variants. Keep imports clear and grouped, functions small, and comments focused on why. Prefer explicit async error handling; do not silently swallow failures. Review accessible labels, semantics, focus and equivalent chart tables on each platform. These conventions and Google-specific rules not listed above require human review; Prettier is not a full Google-style validator.

### Before submitting

Run `pnpm format:check`, `pnpm typecheck`, `pnpm lint`, `pnpm security:secrets`, `pnpm security:audit`, `pnpm test` and `pnpm build`. The required `verify` CI job runs the same non-mutating checks. Review the PR Checks tab and latest `verify` summary, including separate CodeQL and Branch name checks; see [security reporting](docs/security.md#pull-request-test-reporting). Verify source and licences before extending the catalogue; never commit credentials. The formatter baseline was applied in a dedicated formatting commit; introduce future broad reformatting separately from behaviour changes.
