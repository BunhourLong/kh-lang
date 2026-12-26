# Security policy

## Supported versions

Only the latest published `0.x` release of `kh-lang` (npm) and `kh-lang-core`
(crates.io) receives security fixes. Upgrade before reporting an issue.

## Reporting a vulnerability

Report vulnerabilities privately through GitHub Private Vulnerability
Reporting:
<https://github.com/BunhourLong/kh-lang/security/advisories/new>

Do not open a public issue, pull request or discussion for a vulnerability.
Include the affected version, platform, a minimal reproduction and the impact
you observed.

## Security boundaries

- The Rust core (`crates/kh-lang-core`) is pure Rust with no external
  dependencies. The Node.js addon only translates between JavaScript and the
  core.
- Non-test Rust code does not use `unwrap()`, `expect()`, `panic!()` or
  unchecked indexing, so no panic crosses the FFI boundary. Invalid option or
  custom-word inputs throw an `Error` with a stable code (`ERR_KH_OPTIONS` or
  `ERR_KH_WORDS`), and wrong argument types throw N-API errors rather than
  panicking.
- Custom words are bounded: at most 256 characters (Unicode code points) per
  word, and at most 100,000 words and 1,000,000 characters in total per
  `Segmenter`.
- npm packages are published from GitHub Actions with npm provenance (SLSA
  build provenance signed through Sigstore), so each tarball can be traced to
  the workflow run and commit that built it.
- `kh-lang-core` is published to crates.io from GitHub Actions through
  crates.io Trusted Publishing (OIDC), with no long-lived API token.

## Repository protections

These settings are active on `BunhourLong/kh-lang`:

- Branch ruleset `Protect main`: blocks deletion of `main` and force pushes;
  fast-forward pushes are allowed.
- Tag ruleset `Protect release tags` (`v*`): blocks deletion, updates and force
  pushes of release tags.
- Dependabot vulnerability alerts and Dependabot security updates are enabled.
- Private Vulnerability Reporting is enabled.

Workflows pin every action to a full commit SHA, start from
`permissions: {}` with least-privilege job permissions, check out with
`persist-credentials: false`, and run `npm ci` and `npm publish` with
`--ignore-scripts`.

## crates.io Trusted Publishing (OIDC)

The `publish-crate` job in `.github/workflows/release.yml` publishes
`kh-lang-core` on every `v*` tag whose version is not yet on crates.io. It
exchanges the job's GitHub OIDC token for a crates.io token through
`rust-lang/crates-io-auth-action`. That token expires after 30 minutes and is
revoked when the job ends. In the workflow as committed, only this job runs in
the `crates-io` environment. crates.io checks the workflow file and
environment, not the commit, so a new `v*` tag pushed on any commit (the tag
ruleset blocks changing existing tags, not creating new ones) can run its own
version of `release.yml`. The environment's protection rules are the real gate.
Setup, done once by a crate owner:

1. Publish the first version manually with an API token. Version 0.3.0 was
   published this way on 2026-12-16.
2. On crates.io, open `kh-lang-core` → Settings → Trusted Publishing → Add →
   GitHub, and enter repository owner `BunhourLong`, repository name
   `kh-lang`, workflow filename `release.yml` and environment `crates-io`. The
   environment is required here: without it, any job in `release.yml` with
   `id-token: write` (such as the npm `publish` job) could mint a crates.io
   token.
3. In the GitHub repository settings, add protection rules to the `crates-io`
   environment: a deployment tag rule for `v*` and required reviewers. GitHub
   creates the environment on the first run that uses it, so the rules can be
   added before or after that run.
4. Revoke any crates.io API token that is no longer needed.

## npm Trusted Publishing (OIDC) cutover

The release workflow still publishes with the `NPM_TOKEN` secret. The publish
job already runs on Node 24 (`npm >= 11.5.1`) with `id-token: write`. To switch
to npm Trusted Publishing:

1. Ensure all 9 packages exist on npm, including the three platform packages
   added in 0.3.0 (`kh-lang-linux-x64-musl`, `kh-lang-linux-arm64-musl`,
   `kh-lang-win32-arm64-msvc`).
2. On npmjs.com, configure GitHub Actions Trusted Publishing for repository
   `BunhourLong/kh-lang` and workflow `release.yml` on all 9 packages, with
   direct `npm publish` enabled on each trusted publisher.
3. Update `.github/workflows/release.yml`: remove `NODE_AUTH_TOKEN` from the
   publish steps, and replace `npm whoami` (which requires a token) with the
   explicit npm maintainer handle in the `npm owner ls` ownership check.
4. Publish a release within 2 days of configuring the trusted publishers so
   every package completes its first successful OIDC publish before npm's
   2-day configuration expiry.
5. Delete the `NPM_TOKEN` repository secret once OIDC publishing succeeds.
