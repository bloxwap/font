# CI runners

Quality, documentation, and npm release workflows run on ephemeral GitHub-hosted `ubuntu-24.04` runners for clean-room isolation and 1 Gbps download/upload bandwidth. Org-wide security scans (`security-pr.yml`, `security-nightly.yml`, `security-weekly.yml`, and the `security` jobs in `docs.yml` and `publish_npm.yml`) run on self-hosted Apple Silicon Mac minis:

```yaml
runs-on: [self-hosted, macOS, ARM64]
```

Mac mini security jobs never run fork PR code (`github.event.pull_request.head.repo.full_name == github.repository`). PR code builds and tests execute exclusively on ephemeral GitHub-hosted `ubuntu-24.04` runners so unreviewed branches cannot persist state or share caches with release security gates.

## npm trusted publishing

[npm trusted publishing and provenance require GitHub-hosted runners](https://docs.npmjs.com/trusted-publishers/). `.github/workflows/publish_npm.yml` uses a 3-job `[security, prepare] -> publish` DAG:

- `security` runs on `[self-hosted, macOS, ARM64]` (org release profile) concurrently with `prepare`.
- `prepare` runs clean-room on `ubuntu-24.04` with `permissions: { contents: read }`. It validates strict semver formatting on `packages/npm/package.json`, verifies that `HEAD` equals the dereferenced `refs/tags/v<version>` commit SHA and is an ancestor of `origin/main` on both `release` and `workflow_dispatch`, checks whether that version is already on npm, installs hash-pinned Python build dependencies (`packages/npm/requirements-ci.txt` with `pip install --require-hashes --no-deps`), builds and tests `@bloxwap/font`, packs `./package.tgz` once, computes its SHA-256 digest as a job output, and uploads only `package.tgz` (no scripts).
- After both `security` and `prepare` succeed, `publish` runs on `ubuntu-24.04` under `environment: npm-release` with `permissions: { contents: read, id-token: write }`. It verifies bundled `npm >= 11.5.1`, checks `ACTIONS_ID_TOKEN_REQUEST_URL` / `ACTIONS_ID_TOKEN_REQUEST_TOKEN` inline (executing no artifact JavaScript), verifies `package.tgz` against `prepare`'s SHA-256 output, and publishes with `--access public --provenance --ignore-scripts`.

Configure the GitHub `npm-release` environment with required reviewers and a deployment branch/tag policy restricted to protected `v*` tags (or `main`); the workflow references this environment, but protection rules must be configured in repository settings. The workflow-wide `publish-npm` concurrency lock prevents competing publishes.

Keep the `@bloxwap/font` Trusted Publisher bound to organization `bloxwap`, repository `font`, workflow filename `publish_npm.yml`, and environment `npm-release`. `NPM_TOKEN` is not used in the publish workflow.

## Self-hosted security runner labels

Register each Mac mini with the GitHub Actions runner application using all three labels:

| Label | Meaning |
| --- | --- |
| `self-hosted` | Not a GitHub-hosted VM |
| `macOS` | Darwin |
| `ARM64` | Apple Silicon |

## Tooling and hash-pinned dependencies

| Tool | Source | Jobs |
| --- | --- | --- |
| Bun (`packageManager` in root `package.json`) | `oven-sh/setup-bun@v2.2.0` (`bun-version-file: package.json`, `no-cache: true`) | `Documentation / build`, `Font delivery quality / assets`, `Font delivery quality / docs-build`, `Font delivery quality / docs-webkit` |
| Node.js `24` | `actions/setup-node@v7.1.0` (`package-manager-cache: false`) | `Font delivery quality / assets`, `Font delivery quality / docs-build`, `Font delivery quality / docs-webkit`, `Publish to npm / prepare`, `Publish to npm / publish` |
| Python 3.12 + hash-pinned venv | `python3 -m venv` + `pip install --require-hashes --no-deps` using `packages/npm/requirements-ci.txt` or `packages/font/requirements-lock.txt` | `Font delivery quality / assets`, `Font delivery quality / font-toolchain`, `Publish to npm / prepare` |
| Playwright Chromium & WebKit | `bunx playwright install --with-deps --only-shell chromium` (`docs-build`) and `bunx playwright install --with-deps webkit` (`docs-webkit`) | `Font delivery quality / docs-build` (`--project=chromium --workers=4`), `Font delivery quality / docs-webkit` (`--project=webkit --workers=2`) |

## Permissions

Every workflow sets top-level `permissions: {}` and grants minimal per-job scopes:

- `Font delivery quality`: `changes` (`contents: read`, `pull-requests: read`), `assets`/`docs-build`/`docs-webkit`/`font-toolchain` (`contents: read`), `docs` (`{}`)
- `Documentation`: `security` (`contents: read`), `build` (`contents: read`), `deploy` (`pages: write`, `id-token: write`)
- `Publish to npm`: `security` (`contents: read`), `prepare` (`contents: read`), `publish` (`contents: read`, `id-token: write`)

## Workflows and jobs

Redundant standalone workflows (`static-sources.yml` and `hig-drift.yml`), `.github/scripts/macos-python.sh`, and `publish_npm.yml / finalize` have been removed.

| Workflow | Job | Runner | Notes |
| --- | --- | --- | --- |
| Documentation (`docs.yml`) | `security` | `[self-hosted, macOS, ARM64]` | Org release scan (`push: [main]` / `workflow_dispatch`); runs in parallel with `build` |
| Documentation (`docs.yml`) | `build` | `ubuntu-24.04` | Pinned Bun (`no-cache: true`), no mutable `actions/cache`, `bun run docs:build`, Pages artifact upload |
| Documentation (`docs.yml`) | `deploy` | `ubuntu-24.04` | GitHub Pages deploy (`github-pages`, `main` only) |
| Font delivery quality (`font-quality.yml`) | `changes`, `assets`, `docs-build`, `docs-webkit`, `font-toolchain`, `docs` | `ubuntu-24.04` | Ephemeral clean-room PR validation with path filtering and required `docs` aggregator |
| Publish to npm (`publish_npm.yml`) | `security` | `[self-hosted, macOS, ARM64]` | Org release scan; runs in parallel with `prepare` |
| Publish to npm (`publish_npm.yml`) | `prepare` | `ubuntu-24.04` | Strict `HEAD == v<version>` on `origin/main` check, hash-pinned Python build, test, and SHA-256-attested `package.tgz` pack |
| Publish to npm (`publish_npm.yml`) | `publish` | `ubuntu-24.04` | `npm-release` OIDC publish with inline auth check and SHA-256 tarball verification |
| Security (`security-pr.yml`, `security-nightly.yml`, `security-weekly.yml`) | `gate`, `scan`, `semgrep` | `[self-hosted, macOS, ARM64]` | Org-mandated security workflows (including enforced `actionlint` + `zizmor` medium+ on workflow changes) |
