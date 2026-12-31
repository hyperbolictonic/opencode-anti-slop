# Anti-Slop site

Source for <https://hyperbolictonic.github.io/opencode-anti-slop/>, built with
Astro 5 + Tailwind CSS v4 + daisyUI 5 and deployed to GitHub Pages by
`.github/workflows/pages.yml`.

## Local preview

```sh
npm install
npm run dev        # or: npm run preview (after a build)
npm run build
```

The dev server prints the URL including the `/opencode-anti-slop/` base, which
`astro.config.mjs` derives from the repository name. `site/README.md` is the only
instruction file here: the repo-root `AGENTS.md` governs agent behaviour, and a
second copy inside `site/` would be two sources of truth for the same rules.

## Design source

The visual system comes from the Analogue Rebellion ’83 kit. Its briefs are not
in this repository; `src/styles/global.css` holds the theme tokens, and
`public/art/` holds the original SVG assets. Keep the kit rules that still apply:

- paper `#F2E8D5`, ink `#22211E`, red `#C93632`, mustard `#E8B544`, petrol
  `#285B68`, orange `#D56B35`, muted `#655D50`;
- one strong composition per page, flat 2px rules, offset shadow only on primary
  buttons, no gradients, glass or decorative texture behind text;
- text stays legible without JavaScript; code scrolls inside its own container;
- real output, never simulated gate runs or invented versions and metrics.

## Content rules

- Every claim is traced to the repository README or a release. The field-test
  numbers are README-reported results from one project, not a benchmark.
- The kit installs for OpenCode, Claude Code or both (`--target claude` /
  `--target both`). Claude Code support writes `.claude/` (skills, namespaced
  `/anti-slop:*` commands, read-only reviewers and `.claude/rules/anti-slop.md`);
  it never edits `CLAUDE.md`, and `@AGENTS.md` is the recommended import if one
  exists. Reuse judging can use Claude Haiku (`--decisions claude-code`), and
  `find-reuse` accepts `--as` wordings or opt-in `--reword`; the release review
  gate is opt-in. Keep wording aligned with README and UPGRADING.
- The reuse check is partly experimental: `find-reuse` lexical is stable, but
  `--semantic`, the free-first decision cascade and `@reuse-guru` may change.
  Say so; do not present the semantic pass as offline, free or guaranteed.
- The catalogue lists only what the preset manifests actually contain; do not
  invent cards.
- Internal links and assets go through `sitePath()` so the project subpath keeps
  working; external links point at the upstream docs rather than duplicating
  them.
- Update the content when a release changes the facts. A stale claim is a bug.

## Checks

- `npm run build` must pass; CI runs it on every push.
- Check 320 / 768 / 1440 px, keyboard tab order, visible focus, 200% zoom,
  reduced motion, the copy-button fallback, and no page-level horizontal
  overflow.
- **Never reuse a daisyUI class name for a custom component class.** daisyUI 5
  emits its components in the utilities layer, so `.hero`, `.status` and
  `.label` beat anything of ours in `@layer components` regardless of
  specificity. `.hero` stacked the headline and stamp in one cell and `.status`
  collapsed the copy feedback into a dot; neither broke a JS/TS gate or
  Lighthouse. Use a distinct name (`.masthead`, `.copy-status`, `.tag`) and
  check the rendered page.
- The kit's gates scan `scripts/` only. Astro templates are not parsed by the
  JS/TS gates — do not read a green gate run as template validation.
