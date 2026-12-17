# CI runners

GitHub Actions jobs run on self-hosted Apple Silicon Mac minis, except the `publish` job in `.github/workflows/publish_npm.yml`:

```yaml
runs-on: [self-hosted, macOS, ARM64]
```

Mac mini jobs do not call `apt`, `sudo`, or `playwright install --with-deps`. System tools must already be on the machine. Workflow scripts are BSD/`bash` 3.2 portable and write scratch files under `$RUNNER_TEMP`.

## npm trusted publishing exception

[npm trusted publishing and provenance require GitHub-hosted runners](https://docs.npmjs.com/trusted-publishers/). Only `publish` in `publish_npm.yml` runs on GitHub-hosted `ubuntu-24.04`. The workflow uses a 3-job `[security, prepare] -> publish` DAG (the legacy `finalize` polling/deprecation job has been removed):

- `security` and `prepare` run concurrently on `[self-hosted, macOS, ARM64]`. `prepare` checks out with `persist-credentials: false`, validates that `RELEASE_TAG == v$PACKAGE_VERSION` (via `env:`), checks the npm registry (`published=true/false`), and runs fast release unit tests (`packages/npm/scripts/build.test.mjs` and `packages/npm/scripts/check-publish-auth.test.mjs`) with zero 120 MB tarball artifact upload over the Mac mini uplink.
- After both jobs succeed (and only when `needs.prepare.outputs.published != 'true'`), `publish` runs clean-room on `ubuntu-24.04` under `environment: npm-release` with `permissions: { contents: read, id-token: write }`. It sets up Node 24 (`package-manager-cache: false`, using Node 24's bundled `npm >= 11.5.1` without `npm install --global npm@11.6.1`), creates an isolated `$RUNNER_TEMP/font-venv` with Python 3.12 and pinned `fonttools[woff,unicode]==4.66.1` + `brotli==1.2.1`, runs `node packages/npm/scripts/build.mjs` over datacenter gigabit bandwidth, packs once (`npm pack --ignore-scripts`), verifies OIDC auth via `node packages/npm/scripts/check-publish-auth.mjs`, and publishes with `--access public --provenance --ignore-scripts`.

Configure the GitHub `npm-release` environment with required reviewers; the workflow references this environment, but required reviewers must be configured in repository settings. The workflow-wide `publish-npm` concurrency lock prevents competing publishes.

Keep the `@bloxwap/font` Trusted Publisher bound to organization `bloxwap`, repository `font`, workflow filename `publish_npm.yml`, and environment `npm-release`. `@bloxwap/font@0.2.0` already published this way with SLSA provenance, and `NPM_TOKEN` is no longer used in the publish workflow.

## Runner labels

Register each Mac mini with the GitHub Actions runner application using all three labels:

| Label | Meaning |
| --- | --- |
| `self-hosted` | Not a GitHub-hosted VM |
| `macOS` | Darwin (required by Pages artifact packaging and Playwright's cache path) |
| `ARM64` | Apple Silicon |

## Prerequisites

Install these on the runner account **before** the machine picks up jobs. Homebrew is the expected installer; do not grant the runner passwordless `sudo` for CI.

### Operating system

- macOS on Apple Silicon
- Xcode Command Line Tools (`xcode-select --install`) for Playwright and any native Python wheel fallback

### Always on `PATH`

| Tool | Why |
| --- | --- |
| `bash` | Default `run:` shell (macOS 3.2 is enough) |
| `git` | `actions/checkout` |
| `curl` | Docs preview readiness check and SHA-256-verified `uv` bootstrap |
| `gh` | Inlined path filter in Font delivery quality (`docs`) |
| `gtar` | `actions/upload-pages-artifact` on macOS (Homebrew `gnu-tar`; the action invokes `gtar`, not BSD `tar`) |

```sh
brew install gh gnu-tar
# gtar must resolve as the binary name `gtar` (Homebrew ships it that way)
```

### Installed by workflow actions and persistent runner caches

| Tool | Source | Jobs |
| --- | --- | --- |
| Bun `1.4.2` | `oven-sh/setup-bun@v2.2.0` (`no-cache: true` in `docs.yml`) | `Documentation / build`, `Font delivery quality / docs` |
| Node.js `24` | `actions/setup-node@v7.1.0` (`package-manager-cache: false`) | `Font delivery quality / docs`, `Publish to npm / prepare`, `Publish to npm / publish` |
| `uv 0.13.6` + Python 3.12 venv | SHA-256-verified `uv` release tarball + persistent `$HOME/.cache/bloxwap-font/venv-<sha256>` (keyed by `packages/font/requirements.txt`) | `Font delivery quality / docs` (`assets` / `toolchain` scopes; replaces `.github/scripts/macos-python.sh`) |
| Playwright Chromium | `bunx playwright install chromium` (no OS-deps flag) | `Font delivery quality / docs` (`--project=chromium --workers=4`) |

Playwright browsers live on the mini at `~/Library/Caches/ms-playwright`. That directory must be writable by the runner user. Do **not** save it with `actions/cache`: the folder is already shared on disk, and GitHub cache save stalls ~24 minutes for ~1.5 GB (same as `hig` / monorepo #4603). `bunx playwright install chromium` reuses the on-disk cache.

### Persistent on-disk caches (Mac minis)

- `$HOME/.cache/bloxwap-font/venv-<sha256>` — persistent Python 3.12 `uv` virtualenv keyed by `packages/font/requirements.txt` (includes `fonttools[ufo,woff,unicode]==4.66.1`, `brotli==1.2.1`, and the full font build toolchain)
- `$HOME/.cache/bloxwap-font/static-sources/<tag>/` — SHA-256-verified static release ZIP cache used by `packages/npm/scripts/static_sources.py` (never overridden to `$RUNNER_TEMP`)
- `$HOME/Library/Caches/ms-playwright` — Playwright browser cache (on-disk only; never `actions/cache`)
- `$RUNNER_TEMP` — preview logs, path-filter file lists, parallel check logs, Pages tarball, and ephemeral `ubuntu-24.04` publish venv/tarball
- Tool caches used by `setup-bun` and `setup-node` (local on the mini; jobs set `package-manager-cache: false`)

### Network

The runner must reach GitHub (git, APIs, Actions artifacts, Pages, OIDC), `registry.npmjs.org`, the Bun registry, PyPI, and Playwright's browser CDN.

### Permissions

- GitHub Pages deploy (`Documentation / deploy`): `pages: write` and `id-token: write`
- npm publish (`Publish to npm / publish`): `contents: read`, `id-token: write`, and the `npm-release` environment

GitHub Pages uses OIDC on the self-hosted runners; npm uses the GitHub-hosted exception above. Keep the runner application updated.

## Workflows and jobs

Redundant standalone workflows (`static-sources.yml` and `hig-drift.yml`), `.github/scripts/macos-python.sh`, and `publish_npm.yml / finalize` have been removed.

| Workflow | Job | Notes |
| --- | --- | --- |
| Documentation (`docs.yml`) | `security` | Self-hosted release scan (`push: [main]` / `workflow_dispatch`); runs in parallel with `build` |
| Documentation (`docs.yml`) | `build` | `bun run docs:build` and Pages artifact upload (`gtar`); no duplicate PR trigger |
| Documentation (`docs.yml`) | `deploy` | GitHub Pages deploy (`github-pages`, `main` only) |
| Font delivery quality (`font-quality.yml`) | `docs` | Single consolidated shared-checkout job (preserves required check `Font delivery quality / docs`): inlines `scripts/ci-paths.sh` (allow-listed PRs exit in ~5s), runs active `docs` / `assets` / `toolchain` scopes in parallel (`& ... wait`), folds optional HIG drift check (`bloxwap/hig@0e239442...`), runs Chromium `--workers=4` Playwright smoke, and uploads `docs-test-evidence` only on failure |
| Publish to npm (`publish_npm.yml`) | `security` | Self-hosted release scan; runs in parallel with `prepare` |
| Publish to npm (`publish_npm.yml`) | `prepare` | Self-hosted tag/registry validation and fast unit checks (no tarball upload) |
| Publish to npm (`publish_npm.yml`) | `publish` | GitHub-hosted `ubuntu-24.04`; `npm-release`; clean-room Python 3.12 build, single `npm pack`, OIDC auth check, and `--provenance` publish with Node 24's bundled npm |
| Security (`security-pr.yml`, `security-nightly.yml`, `security-weekly.yml`) | `gate`, `scan`, `semgrep` | Org-mandated security workflows (including enforced `actionlint` + `zizmor` medium+ on workflow changes) |
