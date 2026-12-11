# UI review: what is gated, what is judgement

The gate (`check-ui-guidelines.mjs`) covers only rules that can be decided from
source text. Everything that needs taste, a screenshot or a framework model is a
review question, listed here so it is not lost.

## Sources and licence

- [Vercel Web Interface Guidelines](https://github.com/vercel-labs/web-interface-guidelines)
  — MIT, (c) 2025 Vercel Labs. Pinned at commit `434b7f9`.
- `vercel-labs/agent-skills` — `react-best-practices` and
  `web-design-guidelines` skills, MIT per their frontmatter. The agent-skills
  repository root has no `LICENSE` file; the per-skill declaration is the licence
  quoted here. The `command.md` snapshot SHA-256 is recorded upstream as
  `d246b026…`; re-pin both when updating the rule set.

Rules are reimplemented as this kit's own checks. Upstream prose is not vendored;
the pins exist so drift between this list and upstream is visible.

## Gated (deterministic)

`ui.outline-none`, `ui.transition-all`, `ui.icon-button-label`, `ui.click-div`,
`ui.paste-blocked`, `ui.img-alt`, `ui.img-dimensions`, `ui.zoom-disabled`,
`ui.ellipsis`, `ui.drag-affordance`, `ui.reduced-motion`, `ui.hardcoded-intl`,
`ui.min-w-0`, `ui.class-list-bulk`.

In the gate, every rule defaults to `warn`. The **installer's starter
config** ships the thirteen defect-shaped rules at `error` and
`ui.class-list-bulk` at `warn`, so a fresh install can fail on day one; an
existing `anti-slop.config.json` is never rewritten. Override per rule:

```jsonc
"uiGuidelines": {
  "rules": {
    "ui.outline-none": "error",
    "ui.ellipsis": "off"
  }
}
```

On an existing repo, `--update-baseline` records current `error` counts so
adoption needs no cleanup PR; new debt still fails.

`ignorePaths` (globs) exempts files, and the exemption is printed:

```jsonc
"uiGuidelines": { "ignorePaths": ["**/components/ui/**", "vendor/**"] }
```

Omitted, and a shadcn `components.json` present? Its `aliases.ui` directory is
exempted automatically, with a note saying so — vendored primitives are fixed
upstream, and silencing a rule would hide the same defect in first-party code.
`"ignorePaths": []` disables even that default.

## Composition: utilities before markup

A long literal `className` is where maintainability goes first: it cannot be
reused, only copied. The gate flags one past `bulkClassTokens` (default 14) and
names the families it contains (layout, spacing, surface, type, interaction), so
the fix is **several small utilities by concern**, not one monolith:

```css
/* Tailwind 4 */
@utility pane-fill { flex: 1; min-height: 0; }
@utility surface-card { @apply rounded-lg border bg-card p-4; }
```

```html
<div className="pane-fill surface-card">...</div>
```

Tailwind 3 uses `@layer components { .name { @apply ... } }` instead; with no
Tailwind, one class per concern in a CSS module or your framework's style
primitive. Splitting by concern is what makes them mix: a monolith utility moves
the unmaintainable list into CSS and still cannot be composed.

Project-defined `@utility`, `@layer` and CSS-module classes are indexed by the
reuse registry, so `find-reuse "<job>"` returns them and the answer is "extend
this utility", not "write the list again".

## Advisory checklist (not the gate)

Typography and layout — `text-wrap: balance`, heading hierarchy, safe areas,
tabular numerals, optical alignment. These need a rendered view.

Motion taste — durations, easing, whether an animation aids comprehension.
`prefers-reduced-motion` presence *is* gated; whether the motion is any good is
not.

Copy — voice, capitalisation, label consistency (the gate only catches `...`
versus `…`). With a label catalogue configured, copy checks become high-precision;
without one they are judgement.

Data flow and rendering — derived state, effects that should be events,
waterfall fetches. **Delegate to ESLint** (`eslint-plugin-react-hooks`, the React
Compiler lint) rather than duplicating them here. The kit ships no second linter
on purpose.

Framework-specific performance — Next.js/RSC, bundle splitting, barrel-file
avoidance. Out of scope: the kit is framework-agnostic, and it generates
barrel-style indexes itself.

Navigation and state — a URL reflecting filters and tabs, deep-linkable state.
Not applicable to desktop/Electron apps, so not gated.

## Review questions

1. Would a keyboard-only user reach and see this control? (Gated for outline,
   labelled buttons and clickable divs; not for tab order or focus trapping.)
2. Does anything animate for a user who asked for reduced motion? (Gated for
   presence of a guard.)
3. Is every image described, sized and stable? (Gated.)
4. Are the words the product's, not the model's? (Advisory.)
5. Is this a second interaction for a job the app already owns? (See
   `check-affordances.mjs`.)
