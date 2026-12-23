---
name: Layout Composition
description: Shared layout skeletons with slotted content — pages with the same structure MUST reuse one template, not re-implement markup. Load when building or refactoring pages, screens or layouts.
---

# Layout Composition

A layout is a skeleton (columns, regions, chrome), not content. Pages with the
same structure must share one skeleton and differ only in what they put in the
slots.

## Core rule

When N pages share the same structural shape:

1. Extract the skeleton once: `<TwoColumnLayout>`, `<DashboardShell>`,
   `<SettingsLayout>` — placement only, no page-specific content, no data
   fetching.
2. Each page composes: page decides content, skeleton decides placement.
3. Page-specific widgets are their own components, passed in via slots.

This is enforced, not just advised: `check-class-literals.mjs` counts
normalised `className` literals across components and fails when the same
skeleton chrome is re-spelled 4+ times. Ordering and `${...}` interpolations are
normalised away, so a copy hiding behind reordered classes still counts.

```tsx
// Good: three pages, one skeleton
<TwoColumnLayout sidebar={<AuditFilters />}>
  <AuditTable events={events} />
</TwoColumnLayout>

<TwoColumnLayout sidebar={<UserFilters />}>
  <UserTable users={users} />
</TwoColumnLayout>
```

```tsx
// Bad: the second and third page re-implement the 2-column markup
export function UsersPage() {
  return (
    <div className="grid grid-cols-[280px_1fr] gap-6">
      <aside>...</aside>
      <main>...</main>
    </div>
  );
}
```

Signals that a skeleton wants to exist:

- Copy-pasting grid/flex structure between two or more pages.
- Repeating the same `<aside>`/`<main>`/header/scaffold markup.
- "New page" tasks that start by writing container divs instead of picking a
  template.

## Design rules for skeletons
- **Slots over config.** Named slots (`sidebar`, `header`, `actions`,
  `footer`) take JSX. Never pass booleans like `showSidebar` down a template —
  pass the content or don't render the slot.
- **Skeletons are dumb.** No fetching, no derived state, no store access.
  Only responsive behavior and placement.
- **Empty regions stay empty.** An unfilled slot renders nothing — not a
  placeholder "coming soon" block.
- **Nesting composes.** `<DashboardShell>` may use `<PageHeader>` and
  `<TwoColumnLayout>` internally; pages never reach past the outermost shell.
- **Responsive rules live in the skeleton** (where the grid is), not repeated
  per page.

## Extraction timing

- First occurrence: build it locally but structure it as slots from day one.
- Second occurrence: extract the skeleton (Rule of Two — see
  `reuse-before-create`) and make both pages use it. Never write a third copy.

## Extract long Tailwind chains (rule `ui.class-list-bulk`)

`check-ui-guidelines.mjs` flags a class list whose **static** utility tokens
reach `uiGuidelines.bulkClassTokens` (default **14**) — on a tag
(`className="..."`, braced literal, template literal with `${...}` stripped,
or `className={CTA_CLASS}` resolved to a same-file constant) and on any
assigned/returned string literal in `.tsx`, `.jsx`, `.ts`, `.html` and `.css`
helpers. `cn()`/`cva()` alternatives are not one simultaneous list. The finding
names the families it saw and says "(layout-composition skill)".

**Do not memorise the threshold — extract by concern before you reach it.**
One 10+ utility chain in JSX is a missing utility or a missing component.

### Tailwind v4: one `@utility` per concern (with `@apply`)

```css
/* globals.css */
@utility field {
  @apply rounded-field border border-neutral-200 bg-white px-3 py-2 text-sm;
}
@utility label {
  @apply text-xs font-medium text-neutral-600;
}
@utility caption {
  @apply text-xs text-neutral-500;
}
@utility heading {
  @apply text-base font-semibold text-neutral-900;
}
@utility row {
  @apply flex items-center justify-between gap-2;
}
@utility btn {
  @apply inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium;
}
```

```tsx
// Good: concerns compose in markup; one class per decision, variants stay in JSX
<div className={cn('field', invalid && 'border-red-500')}>
  <label className="label">Name</label>
  <p className="caption">Shown on the invoice.</p>
</div>
<button className={cn('btn', 'bg-neutral-900 text-white hover:bg-neutral-800')}>
  Save
</button>
```

```tsx
// Bad: 14+ utilities in one string, semantic-looking but uncomposable
<button className="btn rounded-[10px] px-4 py-2 text-[13px] font-semibold shadow-sm transition-colors lg:rounded-[10px] lg:text-[13px] lg:font-semibold lg:px-5 lg:py-2.5 w-full">
  Save
</button>
```

- **Compose per concern**, not one monolith utility: a `field-shell` that
  bundles layout + border + shadow + typography + focus ring has merely moved
  the chain into CSS and stops it composing. `field` + `label` + `caption` +
  `row` each own one decision; a component class (`btn`) composes with
  field/action utilities.
- Utility names are semantic (`field`, `label`, `row`, `heading`) so call sites
  read as intent, not Tailwind trivia.
- Tailwind 3 has no `@utility`: use `@layer components { .field { @apply ... } }`.
  `check-ui-guidelines.mjs` reads the installed `tailwindcss` version in
  `package.json` and tailors its advice to v4 or v3.

### Anti-pattern: a class constant

```ts
// Bad: hides the chain from review and turns one styling decision into a shared global
export const CTA_CLASS =
  'btn btn-primary desktop-primary mt-4 h-11 w-full rounded-field text-[13px] lg:min-h-11 lg:rounded-[10px] lg:font-semibold';
```

Name the **concern utility** in CSS (`@utility field`, `@utility btn`, or
`btn-primary` in `@layer components`), not a `*_CLASS` constant. The gate now
scans `.ts` constants and resolves same-file `className={CONST}` to the
literal's line, so moving the chain into a constant no longer hides it:
the finding appears at the tag (or at the constant when it is only exported).

## Anti-patterns

- `UsersLayout.tsx` + `AuditLayout.tsx` + `ReportsLayout.tsx` that differ only
  in imported children.
- A layout component with 10 `show*/hide*` props instead of slots.
- "Template + slot" where the template secretly renders page content.
- Pages hand-rolling the same max-width/spacing/padding wrapper.
- A 10+ utility chain in JSX or a `const *_CLASS = '...'` constant instead of
  small `@utility` classes composed in markup (`ui.class-list-bulk`).
