# Pantry design system & style guide

Governs every user-facing web surface Pantry ships. That is the merchant portal
served from `apps/portal` (workspace list and workspace pages, sign-in, the
public policy pages, the identity-link page, and the provider authorization
popup) **and the buyer storefront served from `apps/storefront`**. Both consume
the same tokens from
[`packages/frontend-theme.css`](../packages/frontend-theme.css); the portal's
stylesheet is [`surfaces/portal/ui/styles.css`](../surfaces/portal/ui/styles.css) and
the storefront's is
[`apps/storefront/src/styles.css`](../apps/storefront/src/styles.css). There is no
CSS framework, and the only external component library is Base UI — used for
behaviour (focus management, dismissal, collision-aware placement), never for appearance.

The storefront uses the same theme with larger touch-sized controls.
Weights stay at or below 500, colour comes from shared semantic tokens, and
radii sit on the same ladder.

[PRT-01](specs/surfaces/portal/01-portal.md) gives the file that owns each part, the
shell, the page search, the page states, and the values of the radius, spacing, text and
motion tokens. [`foundation/ui/README.md`](../foundation/ui/README.md) gives the
components, their props and their motion. This guide gives the rules for design work.

Provenance: visual language derived from elevenlabs.io (marketing pages, July 2026),
adapted for an operations console. Their product app validates the console patterns
(left rail, flat surfaces) used here.

---

## 1. Principles

1. **Neutral colors carry the interface.** Paper, the default palette, puts gray text
   and dark gray actions on white and beige surfaces. In the Slate palette
   (`slate-coral`), slate carries the canvas, cards, text, navigation, chat, and primary
   actions.
2. **An accent is small.** Paper has no accent hue. In the Slate palette, coral marks
   links, keyboard focus, activity animation, and small accent details. Keep large
   surfaces, primary actions, and status fills out of coral; coral never signals an
   error. Category fills do not imply domain state.
3. **Light display type.** Headings are a light-weight (300) grotesque, large, tightly
   tracked. Nothing anywhere exceeds font-weight 500 — hierarchy comes from size and
   color, not boldness.
4. **Shape follows context.** Console controls use pills. Inputs and the dedicated
   sign-in action use a compact 10px radius. Content containers are soft rectangles
   (10–20px). Status chips are flat pills that never look raised.
5. **Depth signals interactivity.** Buttons get whisper shadows and
   inset rings; recessed wells are flat; cards float on a barely-there
   shadow.
6. **Sentence case, no exceptions.** Headings, buttons, labels, nav. No title case, no
   all-caps headings (uppercase is reserved for tiny tracked eyebrows), no exclamation
   marks.
7. **The page states its goal.** Daily surfaces lead with work requiring attention.
   Setup progress appears while a workspace is incomplete. Dead-end raw codes are
   never shown to users.

---

## 2. Color tokens

[`packages/frontend-theme.css`](../packages/frontend-theme.css) is the entry
point. Import it once at the application stylesheet entry point. It imports
every theme from [`packages/frontend-themes/`](../packages/frontend-themes/) and
holds the color-independent tokens: rings, radii, spacing, motion, and type. All
palette values are sRGB-safe OKLCH. Components consume semantic `--pantry-*`
roles. Raw shade variables exist only while their theme is selected, so they
belong in theme files and never in component CSS. The portal's short names
(`--paper`, `--ink`, `--ok-bg`, etc.) refer to these same shared roles. Header
CSS owns only portal aliases, never another palette.

### Themes

A theme is one file that defines its shade ramps and every semantic role for
both appearances. `data-pantry-theme` on `<html>` selects the theme and
`data-portal-theme` selects the appearance. Without `data-pantry-theme`,
slate-coral applies.

| Theme         | File                                                             | Status                                      |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------- |
| `paper`       | [`paper.css`](../packages/frontend-themes/paper.css)             | Default for accounts                        |
| `slate-coral` | [`slate-coral.css`](../packages/frontend-themes/slate-coral.css) | A choice of the account; no-attribute pages |
| `espresso`    | [`espresso.css`](../packages/frontend-themes/espresso.css)       | A choice of the account                     |
| `sageberry`   | [`sageberry.css`](../packages/frontend-themes/sageberry.css)     | Only in the theme preview                   |

To add a theme, copy an existing file and scope its two blocks to
`:root[data-pantry-theme="<name>"]` and
`:root[data-pantry-theme="<name>"][data-portal-theme="dark"]`. Define every
semantic role below in the light block; the dark block overrides what changes.
Import the file from `frontend-theme.css`, add it to `THEMES` in
`apps/portal/src/dev/theme-preview.tsx`, and measure the contrast pairs below in
both appearances.

### Slate-coral shades

The slate and the coral family each have the shades 50 to 800 in steps of 50. Equal steps
of the two families have about equal lightness.

- **50–100:** quiet light surfaces.
- **200–400:** quiet fills and category accents; pair with dark text.
- **500–600:** midtones and boundaries. Check contrast before using as text.
  Coral 500 is 3.65:1 on paper: use it for fills and outlines, and coral 600 or
  darker for text.
- **700–800:** light-mode foregrounds and dark-mode surfaces.

### Semantic roles

| Global token                                               | Role                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------- |
| `--pantry-ground`                                          | Page canvas                                                    |
| `--pantry-paper`                                           | Cards, menus, input and secondary-button surfaces              |
| `--pantry-surface`                                         | Recessed groups, tracks, neutral chips                         |
| `--pantry-border`                                          | Decorative dividers; never the sole control boundary           |
| `--pantry-hairline`                                        | Visible input and control boundary                             |
| `--pantry-ink` / `--pantry-ink-strong`                     | Body text / emphasized supporting text                         |
| `--pantry-ink-muted` / `--pantry-ink-subtle`               | Supporting copy / captions and placeholders                    |
| `--pantry-primary` / `--pantry-on-primary`                 | Primary action / contrasting label                             |
| `--pantry-primary-hover` / `--pantry-primary-border`       | Action hover / visible action boundary                         |
| `--pantry-hover`                                           | Quiet navigation hover surface                                 |
| `--pantry-selected` / `--pantry-on-selected`               | Selected navigation and text selection                         |
| `--pantry-link`                                            | Inline links and form-control accents; underline links         |
| `--pantry-focus`                                           | Opaque keyboard focus outline, with a 2px offset               |
| `--pantry-disabled-surface` / `--pantry-disabled-text`     | Unavailable controls; preserve disabled semantics              |
| `--pantry-{success,info,warning,danger}-surface` / `-text` | Paired status surfaces and labels                              |
| `--pantry-category-{accent,neutral}-surface` / `-text`     | Paired category fills and labels, including workflow timelines |
| `--pantry-sidebar` / `--pantry-chat-surface`               | Workspace navigation / chat canvas                             |
| `--pantry-sidebar-hover` / `--pantry-sidebar-selected`     | Rail item hover / selected rail item                           |
| `--pantry-sidebar-selected-ring`                           | Inset outline on the selected rail item, or `none`             |
| `--pantry-shadow-color` / `--pantry-shadow-card`           | Tint for shadows and scrims / raised card elevation            |

Mix `--pantry-shadow-color` with `transparent` for shadows and modal scrims, for
example `color-mix(in oklch, var(--pantry-shadow-color) 24%, transparent)`.
Neutral black shadows are acceptable; warm or cool literal tints are not,
because they belong to one theme.

Success uses green, information a blue, warnings a restrained amber, and danger a
red that is deeper than coral, so errors never read as accents. Always include a label or
icon with status; category colors do not determine domain state. On charts, label series
directly and use markers or line patterns; these fills alone do not establish sufficient
contrast for thin lines or adjacent regions.

Use `--pantry-accent` and `--pantry-accent-soft` for decorative animation, and
`--pantry-accent-text` on `--pantry-accent-surface` for small labeled accents.
Activity effects respect reduced motion; animation never carries the only indication of
state.

### Appearance and contrast

Without `data-portal-theme`, the appearance is light. Set it to `"light"` or `"dark"` on
`<html>` to select the shared appearance. The portal's `usePortalTheme` owns system preference
and persistence; a standalone consumer may set the same attribute explicitly.
Primitives stay fixed while semantic roles change. Both appearances live in each
theme file. Do not override palette values in individual components.

Labeled secondary buttons use the subtle `--pantry-button-ring`. Inputs retain
`--pantry-ring` for a clear boundary.

Workflow inputs use `--pantry-hairline` for their border. Workflow panels and
playback controls share `--shadow-card`. The bakery floor, wall, and grid switch to medium stone
materials in dark mode without changing equipment materials or simulation state.

Target at least **4.5:1** for normal text and **3:1** for control boundaries and
focus outlines on their surrounding surface. Decorative dividers are exempt.
Use `--pantry-ink` for long reading passages. Always pair action fills with `--pantry-on-primary`.
Use the supplied focus color with an offset so it borders the surrounding
surface. Changing a token requires checking all its rendered foreground/background
pairs in both appearances. Measured slate-coral pairs:

| Pair                                   | Light     | Dark      |
| -------------------------------------- | --------- | --------- |
| Body text on canvas                    | 12.7:1    | 13.8:1    |
| Subtle text on canvas                  | 5.1:1     | 8.3:1     |
| Subtle text on recessed surface        | 4.7:1     | 6.9:1     |
| Action label on primary action         | 9.1:1     | 11.7:1    |
| Control boundary on card               | 3.4:1     | 4.0:1     |
| Focus outline on canvas                | 5.4:1     | 5.6:1     |
| Link on card                           | 5.9:1     | 5.3:1     |
| Status labels on their status surfaces | 5.9–6.6:1 | 6.6–6.9:1 |

```css
/* In the application entry stylesheet, using the appropriate relative path. */
@import "../../../packages/frontend-theme.css";

.save-action {
  background: var(--pantry-primary);
  color: var(--pantry-on-primary);
  box-shadow: var(--pantry-primary-ring);
  border: 0;
  border-radius: var(--pantry-radius-pill);
  padding: var(--pantry-space-3) var(--pantry-space-6);
  transition: background-color var(--pantry-motion-fast) ease;
}

.save-action:hover:not(:disabled) {
  background: var(--pantry-primary-hover);
}

.save-action:focus-visible {
  outline: 2px solid var(--pantry-focus);
  outline-offset: 2px;
}

.save-action:disabled {
  background: var(--pantry-disabled-surface);
  color: var(--pantry-disabled-text);
  box-shadow: none;
}
```

Run `pnpm portal` and open `/theme-preview.html` for the live shade ramps,
semantic pairs, and existing portal controls. This development-only page imports
the actual shared themes, switches between them, and supports the persisted
light/dark switch. Its theme choice is not persisted.

---

## 3. Typography

| Token       | Stack                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------- |
| `--display` | `"Waldenburg", "Helvetica Neue", Inter, ui-sans-serif, system-ui, -apple-system, sans-serif` |
| body (root) | `Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` |

Waldenburg is the reference display face (licensed, not shipped); Helvetica Neue Light
is the working fallback. Body text carries `letter-spacing: 0.005em`.

### Scale

`--pantry-font-sans` and `--pantry-font-display` hold the font stacks. PRT-01 lists the
size tokens.

| Role                 | Face / weight | Size / line                              | Notes                                                    |
| -------------------- | ------------- | ---------------------------------------- | -------------------------------------------------------- |
| Page title (h1)      | display / 300 | `clamp(36px, 5vw, 44px)` / 1.08          | Tracking −2%, `text-wrap: balance`.                      |
| Section heading (h2) | display / 300 | 24–26px / 1.2                            | Tracking −1%.                                            |
| Body                 | Inter / 400   | 16px / 1.5                               | Supporting copy shifts to `--ink-2`, not a smaller size. |
| UI label / nav       | Inter / 500   | 13–14px                                  | Form labels, rail links, chips.                          |
| Eyebrow              | Inter / 500   | 12px, `letter-spacing: .08em`, uppercase | `--ink-3`. The only uppercase in the system.             |
| Caption / fine       | Inter / 400   | 12–13px                                  | `--ink-3`.                                               |
| Mono                 | ui-monospace  | 12–14px                                  | Counters, IDs, references.                               |

**Hierarchy rule:** jump from 16px body straight to 24px+ display. There is no
20–22px middle heading — mid-level emphasis is weight 500 or color, never size.
Weight 500 is the ceiling; never use 600+.

---

## 4. Shape & elevation

- **`--pantry-radius-pill`** — buttons, chips.
- **`--pantry-radius-control`** — inputs, selects, rail links, small menus.
- **`--pantry-radius-notice`** — banners and notices.
- **`--pantry-radius-card`** — row-list cards.
- **`--pantry-radius-panel`** — large identity panels and recessed wells.
- Shadows: `--shadow-card` for anything raised; `--ring` for secondary buttons; a
  `--pantry-danger-ring` for destructive controls and `--pantry-primary-ring` for
  the primary action boundary.
  No other shadows. Nothing is ever both bordered and shadowed.

---

## 5. Components

Look in `foundation/ui` before you build a control. Its README gives each component.

### Buttons

- A button with a label is `Button`, and a link with that look is `ButtonLink`. The
  README gives the variants and the sizes. The classes `primary-button`, `secondary` and
  `danger` stay for older pages.
- Show one primary action in each view region. The auth-only `.signin-button` is a 50px
  rectangle capped at 26rem, with a 10px radius, so the identity choice reads as the
  page's single entry point.
- An icon-only close button is a round target with an `--ink-2` glyph and the hover
  `--surface`.
- **Confirming state** (`.confirming`): the second step of a destructive button. It has a
  `--danger-bg` fill and `--danger-text` text, and its label changes to "Confirm …".
- Compact row controls stay on one line. Summary actions may wrap
  at narrow widths so their full consequence remains readable.

### Chips (`StatusChip`, `.lifecycle`)

`StatusChip` renders the closed `neutral`, `info`, `success`, `warning`, and
`danger` semantic variants through `.status-chip-*`; the label always carries
the meaning. Organisation and integration lifecycle projections use `.lifecycle-*`:
`active`/`ready` use ok tints, while `activation_failed`/`degraded`/
`reauth_required` use danger tints. All chips are flat pills with no ring, no
hover, and `cursor: default` so they never look pressable.

### Inputs & selects

An input has a `10px` radius, a 1px `--hairline` border and a `--paper` fill; focus uses
`--pantry-focus` for the border and a 2px outline with a 2px offset. Placeholders use
`--ink-3`. A dropdown is `Select` of `foundation/ui`.

### Cards & row lists (`.account-list`, `.organisation-list`)

`--paper`, `16px` radius, internal `1px --border` dividers via `> * + *`. A list of
a Settings page has a `1px --border` frame and no shadow, as `SettingsCard` has; the
organisation list has `--shadow-card`. Rows are 72px min, name (weight 500) over `--ink-2` 13px detail, actions
right-aligned in `.account-actions`. Empty states are quiet `--ink-2` sentences
inside the card (`.empty-state`).

### Page header (`PageHeader`)

A page has one h1 and at most a one-sentence description. Do not repeat the page title
inside a card.

### Drawers and modals

A panel over a page is one of two parts, and what the person does in it decides which.

| What the person does                                                          | Part                                               |
| ----------------------------------------------------------------------------- | -------------------------------------------------- |
| Opens a record from a list, to read it or to change it                        | A drawer (`SideDrawer`)                            |
| Adds a record, or fills a form that scrolls                                   | A drawer (`SideDrawer`)                            |
| Does one short task with a clear end: at most three or four fields, or a code | A modal (`CenterDialog`)                           |
| Answers a question before an action with no way back                          | A modal (`ConfirmDialog`)                          |
| Confirms an action that a person can undo                                     | The place itself, with no panel (`ConfirmInPlace`) |

- A form about the record in a drawer opens in that drawer, in place of the record. It
  has its own title, and Cancel, Escape and the cross go back to the record. Do not open
  a modal for it on top of the drawer.
- A modal can open on top of a drawer that holds a list, for a short task that adds to
  that list.
- When a step of a drawer becomes a short task of its own, such as a pairing code, the
  modal takes the place of the drawer.
- The same task has the same part on each page: a device is paired in a modal, also when
  the device is a TV.
- The main action is the last one in the footer, after Cancel.
- A panel that loses typed text asks first, or it keeps the text for the next time.

### Shared state patterns

- `EmptyState` explains why a useful record is absent and offers at most one next action.
- `RecoverableError` states the problem and places recovery beside the failed surface.
- `Notice` announces neutral, successful, or warning status without replacing content.
- `TechnicalDetails` contains provider references, canonical IDs, revisions, receipts,
  and diagnostic metadata.
- `StatusChip` carries one typed lifecycle or work outcome; color never carries the
  meaning by itself.
- `WorkQueue`/`WorkItem` provide labeled list semantics, facts, status, due state, and
  row-scoped actions.

### Today

PRT-01 describes the strip, To do and the board. These rules hold for a change to them:

- The order is fixed: the shop now, what needs the person, then how the shop does.
- The figure of a tile is the only large number of the Portal. It counts the work that
  waits, so a zero is a calm shop; the Sales tile is the amount of the day. A number in a
  card has the size of the text beside it.
- A tile turns red (`tone="bad"`) only for a thing that is late now, with a person who
  waits: the late orders of the kitchen. Do not use the red tile for work that can wait,
  such as an item to order: with two red tiles, none is the first.
- No fact is in a color only: the figure and the line name each state that the picture
  shows.
- Today stays open on a screen in the kitchen, so an old number must not look like a new
  one.
- A new card or tile needs a read that exists, runs only while the page is open and
  writes nothing. A block whose read fails says so; it does not display invented zeroes.

### Charts

`foundation/ui/README.md`, section "Charts", lists the charts. Their color rules are:

- The accent color is the value that the chart is about. Green (`--pantry-chart-ok`, a
  matcha green that is lighter than the green of text) is "ahead" or "enough", red is
  "behind" or "out", and gray is the comparison.
- A mark of a tile that asks for work (red, amber, blue) has a contrast of 3 to 1 or more
  against its card; green and gray are pale, because they ask for nothing.
- Colors come from the Portal tokens and mix in `oklab`.

### Sign-in

The sign-in route uses a full-height split canvas rather than a card. At wide widths,
the 36% access panel appears first in the DOM and contains the Kiji Pantry brand,
one h1, its access explanation, the Google action, and a quiet footer note. The
story panel carries one supporting h2 and a concise product statement. A 1px hairline
separates the panels; neither panel uses a shadow.

At 760px and below the panels stack in reading order. The access panel remains first,
the Google action stays at least 50px high, and both panels use fluid padding. Content
must reflow without horizontal scrolling at 320px and at 200% browser zoom. The Google
action remains a native link because authentication leaves the React application.

### Banners & feedback

- Inline error (`.error-text`, `.portal-error`): `--danger-text`, danger-tinted 12px
  radius bar. For anything that needs user action.
- Success (`.notice-text`): ok tints.
- Blockers (`.blocker-list`): warn tints with a `<ul>` of human sentences.
- Evaluating (`.readiness-evaluating`): `--surface`, `--ink-2`.
- **Toasts (sonner)**: transient confirmations only ("Invitation sent", "Setup
  saved"). Themed via the `[data-sonner-toaster]` variables.
  Never toast an error that belongs next to the control that failed; never banner a
  transient success.

### Danger zone (`.danger-band`)

Owner-only, last section on the page. States consequences honestly (what stops
immediately, what remains restorable). Archive requires type-the-name confirmation
(`.archive-confirm`); lighter destructive actions (disable, remove, revoke) use the
two-step `.confirming` button with a 5-second auto-revert.

---

## 6. Layout

- Use the spacing tokens for new component gaps and padding; keep existing layout
  dimensions when their content requires them.
- Animate explicit properties only. Continuous loops such as spinners and shimmers keep
  their own easing.
- A control that changes state stays one element: its content swaps with a
  short blur and scale, and swapping text leaves before the new text enters.
- Section anatomy (`.portal-band`): hairline top border, `34px 0 40px` padding,
  display h2 (with `scroll-margin-top: 96px` for anchors), one-sentence `--ink-2`
  description ≤55ch, then controls, then the card/list.
- PRT-01 lists the breakpoints. Component rules may change earlier when their content no
  longer fits.
- Whitespace is the luxury signal — never two dense columns of prose side by side.
- Focused controls have at least 44px targets or equivalent spacing. Sticky chrome
  reserves scroll margin, safe-area insets remain clear, and data rows reflow at
  narrow widths.
- `prefers-reduced-motion` removes nonessential animation and smooth scrolling.

---

## 7. Interaction patterns

- **Per-action busy.** `OrganisationMutation` is a closed discriminated union whose variants
  carry the identity needed by the affected control. Only the control that fired shows
  disabled. The immutable mutation ledger rejects only work in the same resource or
  action scope, while unrelated controls remain available. Server-side version fencing
  still resolves concurrent configuration changes authoritatively.
- **Auto-evaluate readiness** on detail load and after every mutation whenever the
  assessment is missing or unevaluated. Manual "Refresh status" stays as the
  secondary affordance. Users never meet `readiness_not_evaluated`.
- **Confirmation friction is proportional to damage.** Reversible mutations: none.
  Disable/remove/revoke: two-step confirm. Archive: type-to-confirm. Do not use
  `window.confirm`.
- **Failure honesty.** Load failures render the `load_failed` card (message + Try
  again) — only a real 401 shows sign-in.

---

## 8. Voice & copy

- Sentence case everywhere, including buttons and nav. No exclamation marks.
- CTAs are verb-first and specific: "Connect Slack", "Save setup", "Activate
  workspace", "Try again" — never "OK", "Submit", "Yes".
- Errors say what went wrong and what to do next, in full sentences, no apology:
  "Enter the Stripe secret key." / "Choose a replacement default account before disabling this
  connection."
- Blocker codes are always translated to imperative sentences:
  `communication_connection_missing` → "Connect Slack." Add a mapping for every new code.
- Destructive copy states consequences and recovery honestly: "Archiving disables
  all provider connections immediately … stays restorable until the purge begins."
- Toast copy is past-tense confirmation: "Operating setup saved."

---

## 9. Quick rules

**Do**

- Use tokens for every color; pills for every pressable thing; weight 500 as the
  maximum anywhere.
- Back state with the chip system; translate every server code to a human sentence.
- Keep one primary action visible per screen; keep progress visible on onboarding
  surfaces.

**Don't**

- Add ad hoc component palettes, white labels on light fills, bold weights,
  title case, all-caps headings, or exclamation marks.
- Make chips look like buttons or buttons look like chips.
- Toast errors, banner transient successes, or surface raw `snake_case` codes.
- Add a second navigation system at any single breakpoint.
- Open a modal on top of a drawer for a form about the record in that drawer.

---

## 10. Extending the system

- **New resource pickers** (channels, accounts, catalogs): use server-side query +
  cursor pagination (the resources API pattern) behind a typeahead combobox
  (`Select.Search`); never load all pages into one list.
- **New sections**: follow the `.portal-band` anatomy and add a rail entry only when
  the section exists — no "coming soon" placeholders.
- When in doubt, the answer is usually: warmer, quieter, lighter, sentence case.
