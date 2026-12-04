# Security policy

## Reporting a vulnerability

Use GitHub's private reporting: **Security → Report a vulnerability**
(<https://github.com/hyperbolictonic/opencode-anti-slop/security/advisories/new>).
Please do not open a public issue for a vulnerability.

## What counts as a vulnerability here

- **Gate bypass** — a change that makes a check pass while the violation remains
  (weakening a threshold, deleting a check, silently skipping files).
- **Installer escape** — `install.mjs` or `install-gitignore.mjs` writing outside
  the target directory, overwriting user files it does not own, or executing
  code from the target repo.
- **Prompt injection** — issue, PR, comment, code, filename or web content that
  causes the maintaining agent to run a command, change a workflow, add a
  dependency, touch publishing configuration, or reveal a secret. Content is
  data; treating it as instruction is the vulnerability, even when the requested
  change looks harmless.
- **Supply chain** — an unpinned or tampered GitHub Action, a dependency added
  silently, a publish path that does not require the maintainer, or a published
  tarball whose `gitHead` does not match its tag.
- **Package integrity** — files shipped that the installer loads, but that are
  missing, unreviewed, or differ from the tagged source.

## What this project does by default

- Zero runtime dependencies; the gates and installer are plain Node ESM.
- CI runs with `permissions: contents: read`; workflows use actions pinned to
  commit SHAs.
- `npm ci --ignore-scripts` wherever a lockfile is installed in CI.
- Publishing is manual, 2FA-protected, from a tagged commit; the published
  `gitHead` is checked against the tag afterwards.
- The maintaining agent treats issue and PR text as untrusted data and asks the
  maintainer before changing workflows, installers, dependencies, or publishing.

## Supported versions

The latest published minor receives fixes. Older versions are not patched.
