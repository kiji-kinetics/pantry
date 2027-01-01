# Agent UI components

These components are reusable presentation and interaction building blocks for
agent conversations. Import them from the stable UI entrypoint:

```tsx
import {
  Attachment,
  InlineCitations,
  MessageScroller,
  QuestionCard,
  ReasoningSteps,
  ResponseActions,
  StreamingText,
  EmptyState,
  TaskList,
} from "../../ui";
```

The components accept plain typed props and do not depend on Chat route state.
Each component imports its own styles, so a direct
component import remains styled. The preview at
`/agent-components-preview.html` is the canonical visual reference for their
interactions and motion.

Use the exported prop and domain types from the same entrypoint when building a
new surface. Chat-specific adapters stay under `features/chat`.

### PageHeadingActions

`PageHeadingActions` puts the actions of a whole page, such as Save changes, at
the end of the row of page tabs. The Portal shell wraps the heading and the page
in `PageHeadingActionsScope`; `PageHeader` holds the place
(`PageHeadingActionsHost`). A page with no scope around it, such as a preview,
shows the actions in place. A page that heads itself has no place, so do not
use it there. The actions render outside the page element: give them the tokens
and the classes that they need.

### PageTabs

`PageTabs` shows the pages that share one title as a strip of link tabs under
that title. Each tab is a link to a page with its own address, and the tab of
the open page has `aria-current="page"`. `open` opens a page in place; a click
for a new tab goes to the browser. The Portal frame draws it for the pages of
a sidebar entry (`surfaces/portal/ui/workspace-navigation.tsx`). Use it only
for pages with their own address. The views inside one page are `ViewTabs`,
so that the two levels look different.

```tsx
<PageHeader
  title="Ingredients"
  description={null}
  tabs={
    <PageTabs
      label="Ingredients pages"
      tabs={[
        {
          id: "inventory",
          label: "Stock levels",
          href,
          current: true,
        },
        {
          id: "suppliers",
          label: "Purchasing",
          href: purchasingHref,
          current: false,
        },
      ]}
      open={openPage}
    />
  }
/>
```

### ViewTabs

`ViewTabs` shows the views inside one page as underlined text tabs, such as
Today, Tomorrow and Last 7 days on the Bakes page, or the views of
Purchasing. The open view is state of the page and has no address, so each tab
is a button with `aria-pressed`. `attention` gives the number of things that
wait in a view.

```tsx
<ViewTabs
  label="Bakes views"
  tabs={[
    { id: "today", label: "Today", selected: true, select: openToday },
    {
      id: "tomorrow",
      label: "Tomorrow",
      selected: false,
      select: openTomorrow,
    },
  ]}
/>
```

### The place on a page

`useSurfacePlace` (`features/surface-observation.ts`) tells the chat where the
person is on a page: the open tab, the filter or the search words, the selected
rows, and changes that are not saved. It also gives the agent the way to open a
tab or to set the filter: pass the state change of the page. The names of the tabs are
in `PORTAL_PAGE_TABS` of `@kiji-kinetics/control-api`; a page with new tabs adds
them there. `useSurfaceRecord` names the record that a page opens in a dialog or
a panel. A page whose records open in place (`PLACE_RECORD_PAGES`: Recipes and
Devices) also gives `records`: `has(id)` says if the page shows the record, and
`open(id)` opens it as the click of the person does. A class component renders
`SurfacePlaceMark`. A page with a `LeaveGuard`
gives no `unsaved`. A page whose changes stay when the person leaves, such as a
shared draft, gives `draft`.

```tsx
useSurfacePlace({
  page: "inventory",
  tab: { open: view, show: setView },
  search: { words: query, write: setQuery },
  filter: namedFilter(FILTERS, "all", filter, setFilter),
});
```

### SegmentedChoice

`SegmentedChoice` is one choice of two to four short options in a form, as a
pill of native radios. Its `label` names the choice for a screen reader. Use
`Select` for more options, and `ViewTabs` for the views of a page. An option
with `lang` marks a label in another language, such as `日本語`. An option
with `icon` shows the icon, and its label is for a screen reader. `size="sm"`
fits a menu or a dense panel. `value={null}` chooses no option, as in the
theme panel, where only the row of the theme that is on shows its mode.

### StepperField

`StepperField` (`stepper-field.tsx`) is a whole number between a minus key and
a plus key, for a finger on a tablet: the pieces to make on a recipe card. It
is the [Base UI NumberField](https://base-ui.com/react/components/number-field).
A key goes to the next multiple of `step`, and a person types any other number
in the field. `label` names the field, `decrease` and `increase` name the
keys, and `unit` is the word after them. A number below `min` is not taken:
the field shows the last good number again when the person leaves it. The
Register and the Bakes page have older keys of their own
(`QuantityStepper`, `bake-step`), with no field.

### Bench timers and the chime

`bench-timers.ts` keeps the timers that a baker starts on a step of a recipe
card. A timer is a record of this browser alone: its end is a time of the
device, in `localStorage` for each Organisation, so it survives a reload and
costs the Platform nothing. `startBenchTimer` runs in the press that starts a
timer, because that touch lets the browser play the sound of its end.
`BenchTimerButton` (`bench-timer-parts.tsx`) is the timer of one step: a
button with the time, then the time that is left and Cancel, then "Time is
up" and Stop. `BenchTimerStrip` is each timer of the Organisation in one row;
the Portal shell places it on each workspace page. The time is always a
number or words, the end is said in an `aria-live` region, and the bell of an
ended timer swings only without reduced motion.

`playChime` (`chime.ts`) is the one sound of the Portal: two short notes. The
kitchen screen plays it for a new order, and a timer plays it at its end. The
caller owns the `AudioContext` and makes it in a touch.

### ChoiceCards

`ChoiceCards` is one choice of two to four options that need more words than
a segment holds: a name and an optional second line on each card, as native
radios. Its `label` is the visible name of the choice. Two options sit side
by side, and more are one column. An option with `name` gives the card
another name for a screen reader. Use `SegmentedChoice` for short words and
`Select` for more options. Import it from `@kiji-kinetics/ui/choice-cards`.

### Languages

The Portal speaks English and Japanese. Text that a person reads
goes into a catalogue beside its component, in both languages:

```tsx
import { defineMessages } from "@kiji-kinetics/std/language";
import { useMessages } from "@kiji-kinetics/ui/language";

const MESSAGES = defineMessages({
  en: { waiting: (count: number) => `${count} waiting` },
  ja: { waiting: (count) => `${count}件が待っています` },
});

const messages = useMessages(MESSAGES);
```

- English is the source; the Japanese object gets its type, so a missing key
  stops the type check. A value with a number or a name is a function.
- `useLanguage()` gives the language. Code outside a component reads
  `portalLanguage()` and `portalLocale()` from `language-state.ts`; pass
  `portalLocale()` to each `Intl` call that the person reads. The formatters of
  `formatting.ts` already follow the language.
- `page-names.ts` names the pages, the sidebar entries, their groups and the
  surface areas (`workspaceAreaLabel`) in Japanese. A new page needs its
  Japanese name there.
- Japanese sentences use です and ます. A button or a label is a short noun or
  verb. A count uses 件 for records and 個 for pieces. Product and brand names stay
  in English. Use the page names of `page-names.ts` in each text, and these words:
  お渡し (hand over), 承認 (approve), 権限リクエスト (permission request),
  決済 (payment), 入金 (payout), 仕入れ (purchasing).
- A function or a prop that words text takes a required `language`. A contract
  file takes it from its caller; it imports no more of `foundation/ui`.
- A fixed value from the server (a status, a unit, a reason) gets its label
  from a client catalogue keyed by the value, with the server's label as the
  fallback.
- A fixed sentence that the server words (a blocker of Today, a refusal, a
  capability name) is in a list of `defineServerTexts`
  (`@kiji-kinetics/std/language`), one file in `packages/control-api/src/texts/`
  for each subject: `home`, `chat`, `chat-requests`, `chat-tools`, `models`,
  `capabilities`, `access`, `orders`, `bakes`, `devices`,
  `kitchen-scenarios`, `inbox`, `brain`. The English sentence is the key. The
  server marks each sentence with `.text("…")`, which changes no text and
  stops the type check for a sentence without Japanese. A sentence with
  values is a template (`"{count} trays are late."`). A component shows
  `.in(language, text)`; a text that the list does not have stays as it is.
  Keep one subject in one list: a template such as `"Read {url}"` would also
  match a capability name that starts with "Read".
- `packages/control-api/src/portal/errors.ts` words each control error code
  in both languages (`CONTROL_ERROR_TEXTS`); `control-client.ts` takes the
  language from `<html lang>`.
- `common-messages.ts` holds the words that several shared parts show:
  Cancel, Close, Try again, Copy, Unavailable and the states of a task or a
  step. Use it before you add one of these words to a catalogue.
- The words of a timeline follow the language: `periodWords` gives "this
  week" or "今週", a noun that a Japanese sentence follows with "の", and
  `duration` gives "12 min" or "12分".
- `LanguageChoice` (`preferences/language-choice.tsx`) is the choice of the
  account menu.
- `pnpm lint:portal-text` counts the English text that a component writes
  itself: JSX text, and a string in `aria-label`, `title`, `placeholder`,
  `alt` or `label`. `scripts/portal-text-ratchet.json` lists each file with
  its count: names that stay in each language, the legal pages and the
  physics evidence of the Simulator. A listed file may not add a text, and a
  new file may not have one. `node scripts/check-portal-text.mjs --list <file>`
  prints the texts of one file.

### Select

`Select` is the [Base UI Select](https://base-ui.com/react/components/select)
with Portal styles in `select.css`. It is the only dropdown in Portal. Its
parts keep the Base UI names and props. `Select.Trigger` adds the caret, and
`Select.Popup` adds the Base UI Portal, Positioner, List and scroll arrows, so
that no page places them itself. Import `Select` from `./select` or the UI
entrypoint.

For a long list that a person finds by name, use `Select.Search`: the same
trigger and popup, with a search field above the items (the Base UI Combobox
with its input inside the popup). It is one part that takes `items`, `value`,
`onValueChange`, and the texts of the trigger, the search field and the empty
list. In a form, give `name` and `defaultValue` in place of `value`, and the
form submits the chosen value; `id`, `invalid` and `aria-describedby` go to the
trigger. An item with `disabled: true` stays in the list with the
"Unavailable" note, and nobody can choose it (the Slack channel field).
`footer` is a quiet part under the list, such as how to find an item that is
missing ("Not in the list? … Refresh list").

```tsx
const LOCATIONS = [
  { value: "tokyo", label: "Tokyo boutique" },
  { value: "paris", label: "Paris boutique" },
];

<label>
  Pickup location
  <Select.Root name="location" required items={LOCATIONS}>
    <Select.Trigger>
      <Select.Value placeholder="Choose a location" />
    </Select.Trigger>
    <Select.Popup>
      {LOCATIONS.map((location) => (
        <Select.Item key={location.value} value={location.value}>
          {location.label}
        </Select.Item>
      ))}
    </Select.Popup>
  </Select.Root>
</label>;
```

`SelectField` is that label with one `Select` for a fixed list of values:
`label`, `items`, `value`, `onChange` and an optional `className` for the
label. Use it for a form field with a dropdown, so that a page does not repeat
the parts.

- Pass `items` to `Select.Root`. Without it, `Select.Value` shows the raw
  value.
- `Select.Root` takes the value props: `value`, `defaultValue`,
  `onValueChange`, `name`, `required`, `disabled` and `multiple`.
  `onValueChange` receives the value, or `null` when nothing is chosen.
- `Select.Trigger` is a `<button role="combobox">`. It takes `id`, the ARIA
  props, `className` and `style`. A wrapping `<label>` names it.
  `variant="ghost"` is for a toolbar or a table cell: no box, a 14px caret.
  `variant="swatch"` is a round 28px button (40px on a touch screen) that
  shows only its children, a colour or a picture of the value, and no caret.
  Name the value in its `aria-label`. `size="sm"` is for a dense panel.
- `Select.Group` and `Select.GroupLabel` replace `<optgroup>`.
  `Select.Value placeholder` replaces a disabled empty option.
- `name` renders a hidden input, so `FormData` and `required` work as with a
  native select.
- Inside a modal `<dialog>`, the popup renders in the dialog, above the page.
- Browser journeys find a trigger by its role and name, or by
  `.pantry-select-trigger[data-name="…"]`, the open popup by
  `.pantry-select-popup[data-open]`, and an item by
  `.pantry-select-item[data-value="…"]`.

`select.css` owns the caret: its size, its inset and the gap before it. Those
declarations are important, so no page rule can move the caret to the edge.
Page CSS targets the trigger as `.pantry-select-trigger`; a page rule for
buttons excludes it with `button:not(:where(.pantry-select-trigger))`.
`pnpm lint:portal-select` refuses a raw `<select>`, an `<option>` outside a
`<datalist>`, a `<Select.Root>` without `items`, a direct
`@base-ui/react/select` import, and page CSS for a `select` element or
`.pantry-select-icon`. Use `Select.Search` for searchable resource lists and
`ActionMenu` for commands rather than form values.

### Button

`Button` (`button.tsx`) is the Portal button on
[Base UI Button](https://base-ui.com/react/components/button). It renders
`<button type="button">`; pass `type="submit"` in a form. Use it for each new
button with a label.

- `variant="primary"` is the main action of a page or a dialog.
- `variant="secondary"` (the default) is each other action.
- `variant="danger"` is an action that removes or stops something.
- `variant="link"` is an action that reads as text, such as Cancel beside a
  main action.
- `size="lg"` is the main action at the foot of a page or a dialog. It is
  44px high and takes the text size of its place. The default `md` is 40px
  high with 14px text.

```tsx
<Button variant="link" onClick={close}>Cancel</Button>
<Button variant="primary" size="lg" type="submit" disabled={saving}>
  Save
</Button>
```

`ButtonLink` is a link with the same look and the same `variant` and `size`.
It takes the props of the router `Link`. Use it where the action opens a
page, so that it stays a link for a keyboard and a screen reader. Do not give
a `Button` a link to render.

A disabled button shows a wait pointer, because a button is disabled while its
write runs. `button.css` owns the look. Each of its rules has more specificity
than a page rule for every raw button of a container, such as
`.home-recovery button`, so that rule does not change a `Button`. A page that
sets the size, the width or the font of a `Button` in its own container
targets `button.pantry-button` there:

```css
.order-queue-actions button.pantry-button {
  min-block-size: 48px;
}
```

The classes `primary-button`, `secondary` and `danger` in `styles.css` give a
raw `<button>` the same look. They stay for the pages that do not use `Button`
yet. Do not use them in new code. A toggle in a segmented control, an icon
button and a row that opens a record are not a `Button`.

### Confirm in place

`ConfirmInPlace` (`confirm-in-place.tsx`) is an action that must be checked
before it runs: a remove of an account or a grant, or a resume after a pause.
The first press replaces the button with the question, the
consequence and two buttons, in place. Only the second press runs
`onConfirm`. No dialog opens over the page or the drawer. `variant` is
`danger` by default; use `primary` or `secondary` for an action that removes
nothing. `labelVariant` changes only the idle button: use `secondary` where a
grid has one such button for each record. `data` gives the confirm button `data-*` attributes, for a page
action that reads its record from the button. When a menu item starts the
action, give `confirming` and `onCancel`: the component then has no idle
button, and shows the question while `confirming` is true (`AccountLine` of
the Integrations area does this for "Remove this Slack workspace…").

```tsx
<ConfirmInPlace
  label="Remove this Square account…"
  question="Remove Kiji Café?"
  consequence="Kiji Pantry stops using it at once and deletes its access."
  confirmLabel="Remove Kiji Café"
  busy={busy}
  onConfirm={removeAccount}
  data={{ "account-id": account.integrationAccountId }}
/>
```

### Dot clouds

`DotCloud` (`dot-cloud.tsx` + `dot-cloud.css`) draws the dot texture of the
theme (`--pantry-texture`) behind the content of its positioned parent. The
parent sets `position` and `isolation: isolate`. The dots stay on their grid,
and a slow wave darkens them in turn. Reduced motion holds the wave still. Only
Paper has a texture. Use it on a page or a panel that has nothing to show: the
sign-in page, the full-page error, the not-found page, a new chat and the Inbox
with no open conversation. Do not put it behind data. `strength` makes it
fainter.

### Grain fields

`GrainField` (`grain-field.tsx` + `grain-field.css`) is a moving, grainy
gradient that fills its positioned parent behind the parent's content. The
parent sets `position` and `isolation: isolate`. One WebGL context draws every
field on the page (`grain-field-renderer.ts`); reduced motion, a field off the
screen and a hidden tab hold the current frame. The 14 named fields of the
Seams site are data in `grain-field-data.ts` (`GRAIN_FIELD_NAMES`,
`grainFieldLabel`), ported from `packages/grain-field-ts` in seams-monorepo.

`GrainFieldSelect` (`grain-field-select.tsx` + `grain-field-select.css`) is
the Select for a field: a `variant="swatch"` trigger with a picture of the
chosen field, and a dark glass popup that lists every field with its picture,
a check on the chosen one and an optional tag. It sits on a coloured ground,
so its trigger is glass and its keyboard focus is darker glass, with no ring.
`grainFieldThumb(field)` gives the picture: the field's colour grid as a small
PNG data URL.

```tsx
<section className="hero">
  <GrainField field={field} pace={0.5} />
  <GrainFieldSelect
    value={field}
    onValueChange={setField}
    label="Hero gradient"
    tags={{ "teal-peach-wisp": "Seams home" }}
  />
</section>
```

The preview at `/gradients-preview.html` shows both on a hero panel.

### Popover and Switch

`Popover` (`popover.tsx` + `popover.css`) wraps Base UI `Popover` with automatic
`<dialog>` top-layer portalling and collision-aware positioning (`Popover.Root`,
`Popover.Trigger`, `Popover.Popup`, `Popover.Title`, `Popover.Description`,
`Popover.Close`). `Switch` (`switch.tsx` + `switch.css`) wraps Base UI `Switch`
(`Switch.Root` + `Switch.Thumb`) for accessible boolean toggles with form input
support. Import both from `../../ui`.

### DateField

`DateField` (`date-field.tsx` + `date-field.css`) is the date control of the
Portal: a button that shows a date in words and opens a calendar of one month
in a `Popover`. Use it in place of `<input type="date">`, which opens the date
picker of the system. The value is a calendar date as `YYYY-MM-DD`. `format`
changes the words on the button, `min` and `max` limit the choice, and
`trigger` passes more props to the button, such as the cell of a `SheetGrid`
and its keys. In the calendar the arrow keys move the day, Page Up and Page
Down change the month, and Enter chooses. The Books journal uses it for the
date of a typed entry.

### SearchField

`SearchField` (`search-field.tsx` + `search-field.css`) is the search box of
a page: the search icon and one text input in a field of the Portal look.
`label` names it for a screen reader, and is the hint when no `placeholder`
is set. The page gives the width through `className`. `size="lg"` is the main
search of a page, over its list. The Books sheets, the Costs toolbar, the
Recipes list and the lists of Settings use it.

### SettingsCard

The parts of a Settings page (`@kiji-kinetics/ui/settings-card`), inside a
`div` with the class `pantry-settings-page`:

- `SettingsGroup` is a section heading with its cards below.
- `SettingsCard` is the frame: one border, no shadow, the card radius. The
  lists of the other Settings pages have the same frame.
- `SettingsFacts` shows facts as label and value rows. A row can have a `note`
  below its value and an `action` at its end. `labelFor` names a field in the
  value. `inset` is for facts inside a `SettingsRow`.
- `SettingsAmount` is an amount against its limit, in words with a bar below.
- `SettingsRow` is one setting: its name, what it does, its `control` at the
  end, and its details below.

### Canvas pages

A canvas page gives its whole window to one working surface, such as the menu
editor or the Simulator. The page calls `useCanvasChrome()` (`console-tools.tsx`).
On a wide screen the shell then draws no rail and no top bar, and the hook
returns what the page draws in their place. `CanvasMenu` and `CanvasConsole`
(`canvas-chrome.tsx`) draw it: a menu with the way home and the search, and the
console's tools. The page places the two containers with `className`; add the
page's own menu items with `sections`. On a narrow screen the hook returns
null and the shell draws its own bar.

A page that stays mounted while it is hidden must not keep the rail away. Put
it in `ConsoleToolsGate` with `active` set to its visibility: while it is
hidden, the hooks return null and the shell draws the rail and the top bar.
The Portal passes `ConsoleToolsGate` to `BakeryWorkspaceReveal` as its `gate`
for the kept Kitchen scene: the Kitchen contract imports no UI module.

```tsx
const chrome = useCanvasChrome();
{
  chrome === null ? null : (
    <>
      <CanvasMenu className="my-page-menu" chrome={chrome} label="Simulator" />
      <CanvasConsole className="my-page-console" chrome={chrome} />
    </>
  );
}
```

### Side drawer

The style guide says which panel a task gets (`docs/style-guide.md`, "Drawers and
modals"): a drawer for a record or a long form, a modal for one short task or a
question. A form about the record in a drawer opens in that drawer.

`SideDrawer` (`side-drawer.tsx` + `side-drawer.css`) is the one Portal drawer.
It is a modal `<dialog>` that opens from the inline end and fills the screen on
a phone. Escape and a click on the backdrop call `close`, and focus goes back
to the control that opened it. The children render only while the drawer is
open; wrap plain content in `.side-drawer-body`. `footer` holds the main action
and stays at the bottom edge. Do not add Vaul or a second drawer. If a drawer
needs a swipe or drag gesture, add it to `SideDrawer`. Render the panel that takes the
place of another one after it: then the focus goes back to the control that opened the
first one.

`CenterDialog` (the same file and props) is the same panel in the middle of the
window, for a short task with a clear end: a form of a few fields. It fades and
resizes with the other modals. `ConfirmDialog` (`confirm-dialog.tsx`) is the
question before an action that has no way back, such as the close of a month:
the question, the consequence, the last numbers of what the action settles, and
Cancel beside the action. Use `ConfirmInPlace` for an action that a person can
undo.

`LeaveGuard` (`leave-guard.tsx`) asks before a person leaves a page with
changes that leaving loses. Give it `page`, `unsaved`, a function that it reads at each
move, and the question in the person's language. A link to another page address
opens its dialog (the default is **Keep editing**); a reload or a closed tab gets
the question of the browser. The chat that opens beside the page does not leave
it. Each page with a draft uses it: do not wire `useBlocker` or `beforeunload`
in a page.

### Detail links

`DetailLinks` (`detail-links.tsx` + `detail-links.css`) is the list of links at
the foot of a record drawer. Each link opens the same record on another page,
with the record in the address: an ingredient on Stock levels links to its
price in Costs & margins (`?inventoryItem=`). The recipe sheet of the Recipes
page has the same kind of link in its footer (`?recipe=`). Pass `links` as `{ label, to }`; an empty list renders nothing.

### Work list

`WorkList` is one list of work for a person, as To do on the Today page. Its
children are `WorkRows`, one for each source of work: Approve, Bake, Order,
Pack, Problem. A row is one thing to do, on one line. It starts with the kind
of its source and has a title, one note in muted text after it, one number at
most and one action at most. On a phone the note is below the title. An action
is `write` (a button that changes a record from this page, with `busy` while the
write runs) or `open` (a link to the page where the person does the work). A
`quiet` row has nothing to do, so the list does not show it. The `content` of a
source is `loading`, `unavailable` or `ready` with the rows; an `unavailable`
source is one row that says so. A list with no rows shows the `empty` line, and
`onCount` gives the page the number of rows. Do not put a second number or a
second action in a row: open the page of the work instead.

### Charts

`@kiji-kinetics/ui/charts` holds the charts of the Portal, drawn with
[visx](https://visx.airbnb.tech/). Import them from that entry, not from the
index, so that a page with no chart loads no chart code. A chart takes numbers
that the page calculated and reads nothing.

- `ChartCard` is the frame: a title, the facts of the chart in one line of
  words (`line`), a `ChartLegend`, and the chart. `wide` takes a full row of a
  board. `ChartLine` is a second line of facts inside a card.
- `PaceChart` shows how a total grows through a period against an earlier
  period, with a dashed projection. The space between the lines is green where
  the current period is ahead and red where it is behind.
- `Ring` fills with a share around a picture, in the tone `accent`, `ok` or
  `bad`.
- `LevelBar` is a level against a target, with a mark.
- `ShareBar` is the parts of one whole as one bar, with their names below; the
  `accent` part is the one that the bar is about, and a `free` part is the empty
  rest, in the track colour. `legend="rows"` gives each name its own row with its
  figure at the end, for a narrow menu.
- `DayBars` is one bar for each day of a week.
- `MixChart` is the parts of one whole as tiles, each with the size of its
  value; a tile that is too small for its words shows none.
- `HeatGrid` is a grid of shares, one cell for each row and column, with a
  frame around one cell.
- `DemandBars` is the pieces sold on some days, with a lighter top for the
  pieces lost after a sell-out, a mark for the level of each day and a dashed
  line for a target level. Each bar sits on whole pixels.

Say each fact of a chart in words beside it, at the size of the text. Do not
add a second chart library; build a new chart in `charts.tsx` on visx. A
`GlanceStrip` with `links={false}` shows its tiles with no link, for a screen on
a wall. `useWallScreen` (`wall-screen.ts`) gives such a screen the full screen,
a screen that does not sleep and the chime, and `wall-screen.css` gives its
dialog the whole window.

### Trace

`Trace` builds its rows on Base UI `Collapsible`. Each part has a Portal class
(`pantry-trace`, `pantry-trace-line`, `pantry-trace-title`, ...) that `trace.css`
styles.
It uses Portal colors, 14px text, 16px icons, and 8px row gaps.
The reference video presents these rows inside twelve demonstration cards.
The development preview at `/trace-preview.html` reproduces those patterns with
simulated data and a complete turn. It includes replay, pause, manual events,
light and dark themes, and slow or reduced motion.

Import `Trace`, `TraceLine`, `TraceIcon`, `TraceTitle`, `TraceDescription`,
`TraceCollapsible`, `TraceCollapsibleTrigger`, and `TraceCollapsibleContent`
from the UI entrypoint. A line requires one presentation status: `completed`,
`running`, `error`, or `pending`. Put the status in the title or accessible text
as well. Icons remain decorative. A plain line is text. An enclosing link or
trigger supplies its interaction and keyboard behavior.

`TraceCollapsible` accepts `defaultOpen` for local state, or `open` with a
required `onOpenChange` callback for controlled state. These modes are mutually
exclusive. `keepMounted` on the content preserves nested disclosure state.
For streamed content, use `open={readerChoice ?? running}` and store the reader's
choice in `onOpenChange`. New chunks must preserve that choice.

Panel height and chevrons use the existing 210ms quick motion token.
New rows and detail blocks use the same short transition: an opacity fade and
a 4px rise. Existing rows keep their position and opacity. The chevron fades
with its incoming row. CSS starting styles require no timer or delivery queue.
Transitions can reverse during an active animation. Running titles use the
shared chat shimmer: a 1.8-second sweep with a proportional highlight and a 70%
base layer. Trace and response indicators share `activity-shimmer.css`.
Set `spinning` on `TraceIcon` for a one-second loader rotation.
Reduced motion removes the shimmer, rotation, and panel motion. Touch pointers
receive 44px triggers. Desktop rows keep the compact reference spacing.
The `ReasoningSteps` adapter composes Trace for accepted Portal tool events.
Tool identity preserves inspected details when an event receives its receipt.
Chat shows the work of each turn as one line above its answer, such as
"Worked for 6s · 2 steps" (`surfaces/portal/ui/features/chat/turn-activity.tsx`).
The line opens to the turn's progress notes, its tool steps by destination, its
decided approvals and its recorded receipts, with one Trace gap between them.
Each item opens to its details. An approval that waits for a decision, and a
receipt with a failed or unknown outcome, stay open in the chat outside the
line. For a manager, the open line ends with **Run details**: it reads the
chat's Case through the chat's own access, and opens that Case in Agents ›
Activity, where the run record shows each tool input and output. The time of
an answer holds its model use as a tooltip.

Source references, pending messages, and accepted progress updates also use
Trace. Streamed progress labels now reach the working indicator. Terminal logs
and error stacks appear as stored tool results. The runtime has no structured
plan, test-result, or public reasoning event contract, so those gallery examples
remain demonstrations. No private model reasoning is exposed.

The native journey is `workers/platform/tests/e2e/chat-execution.test.ts`.
Run it with the platform's E2E Vitest configuration. It checks real accepted
tool data, pagination, Actor restart, and denied reads from another member. The
browser journey is `scripts/frontend-foundation/chat-trace-journey.js`,
starting from
`/chat-preview.html?scenario=trace-execution&conversation=conv_00000000-0000-0000-0000-000000000001`.
Its simulated API events check one line for each turn, its nested items, the
open approval and the unknown receipt, Run details, the usage tooltip, sources,
pending work and the phone width in the actual chat UI.

The commerce review uses `CommerceActionTrace` for proposed changes, approval,
execution, and provider receipts. Its controls retain the existing authority
checks. An unknown outcome offers reconciliation through the existing execution
endpoint. A pending reconciliation retains the unknown state. A recorded refund
attempt or accepted provider job does not establish payment settlement or email
delivery. Chat approval and receipt events use the same Trace composition.

The production overview uses `ProductionActivityTrace` with accepted `HostView`
records. It shows task blockers, prerequisites, allocations, and recovery states.
Task links open the existing inspector. Recovery links open the existing review
controls. Paused work stops its shimmer. These records describe simulation;
physical robot dispatch is outside this component.

`/operations-trace-preview.html` renders these production components with sample
commerce responses and the real local simulation worker. Run
`scripts/frontend-foundation/operations-trace-journey.js` and
`scripts/production-simulation/verify-recovery-journey-browser.js` through
`scripts/bakery-robots/browser-acceptance.mjs` for repeatable browser evidence.
The recovery journey includes an occupied destination and two worker restarts.
Both journeys write repeatable evidence under `output/playwright/trace-runtime/`.

The reference preview uses neutral colors sampled from the supplied video.
It includes the official site's Geist and Geist Mono fonts under the SIL Open
Font License in `src/dev/fonts/OFL.txt`. The fonts load locally in the preview.
Its 420px cards match the original proportions at a 2024px viewport. The card
captions, borders, nested guides, and code padding follow the final video frame.
The gallery uses 16px row gaps; Portal retains the standard 8px Trace gaps.
**Replay reference** follows the 500-frame presentation at 30fps. The frame slider
pauses at any frame. The presentation keeps the card surface steady during
100ms text exits and 200ms entrances. Each exit ends before the next entrance,
so words do not overlap. The zoom follows measured source frames 370–398.
Progressive terminal lines and the final staggered grid reveal complete the
presentation. **Show all examples** restores
the interactive gallery. All timing and generated events remain in development
code. They do not schedule or advance real agent work.

Run the repeatable browser journey after `pnpm portal` starts:

```bash
mkdir -p output/playwright/trace
playwright-cli --session trace open http://127.0.0.1:3103/trace-preview.html
playwright-cli --session trace run-code --filename scripts/frontend-foundation/trace-journey.js
```

The journey checks nested state, keyboard controls, streamed content, failure
details, source links, replay, reduced motion, mobile layout, and receipt updates.
It saves screenshots in `output/playwright/trace/`.

The selected chat component appears at `/trace-preview.html#chat-activity`.
It combines the Trace layout and entrances with the original chat shimmer.
Use **Add next step** to inspect arrivals, or **Scenario** to inspect completion,
failure, and approval states. The preview starts expanded through the optional
`defaultOpen` UI prop. Existing chat callers keep their collapsed default.

The live Chat route uses these components. `activity.tsx` projects tool events
into reasoning steps; `sources.tsx` maps response sources to citations and file
attachments. Structured questions submit through Chat's normal message flow.
`ResponseActions` has two buttons: copy, and an optional branch into a new chat
(`onFork`). It has no rating and no regenerate button.

`StreamingText` takes `text` and an optional `streaming` flag. Chat uses the same
renderer for arriving and completed responses. It immediately shows received
text, with overlapping grapheme fades through blue, violet, and rose into the
normal text color. Appended text has a bounded reveal stagger; existing text
does not replay. Settled runs collapse back into plain text, and reduced motion
shows received text immediately. There is no artificial token-delivery queue.
It supports headings, paragraphs, bold, inline/fenced code, quotes, lists,
HTTPS links, tables, and Markdown task checklists. HTML is rendered as text.

`EmptyState` takes a title with optional description, icon, and actions. Chat's
welcome screen uses it; its styles are independent of Chat.

`TaskList` takes stable item IDs, labels, optional details, and explicit states:
pending, running (with known percentage or null), completed, blocked, failed,
or cancelled. It never advances itself. Markdown `[ ]` and `[x]` lists in Chat
map to pending and completed tasks; rich running/blocked states are available
to callers with structured task data. Task updates from backend planning tools
are not currently part of the Chat event protocol.

Working labels shimmer over 1.35 seconds. Completion draws a strike-through on
the smooth spring after a 40 ms delay; percentage and completed-count digits roll
individually on the same spring. The header ring tracks aggregate task progress
and transitions to a check when all tasks finish. Rows use 14px labels and icons at a 26px pitch.
Initial values and
already-completed tasks render immediately. Reduced motion disables these
effects. The preview's **Advance task** control demonstrates percentage updates
and completion without adding a simulated timer to the component.

Use the **Streaming text, empty state, and tasks** section in the component
preview to exercise partial Markdown, pause/resume, completion, task state
changes, and the empty state. The existing motion selector supports inspection
at 10% speed and a reduced-motion preview.

### Voice assistant

`VoiceAssistantCard` reproduces the Aria card from
[Transitions.dev](https://transitions.dev/). Its bottom light uses the same
MIT-licensed `voice-glow@0.2.1` engine. The preview at
`/voice-assistant-preview.html` plays the original simulated conversation,
including the moving colors, voice response, and processing sweep.

The card is controlled. The caller owns the microphone, transcript, and work.
It never requests microphone access. Pass a `VoiceAssistantState` with one of
three states: `idle`, `listening`, or `processing`. A listening state requires
one input: a `level` source (0–1 or a getter), or a `microphone` stream.
The dependency respects reduced motion and stops its driver outside the viewport.

```tsx
import { VoiceAssistantCard, type VoiceAssistantState } from "../../ui";

const voice: VoiceAssistantState = {
  kind: "listening",
  input: { kind: "microphone", stream },
};

<VoiceAssistantCard
  name="Aria"
  initials="AR"
  description="Voice assistant"
  message="How can I help you today?"
  transcript={transcript}
  state={voice}
  theme={theme}
  onToggle={toggleVoice}
/>;
```

The default size is 360 × 340 pixels. `className` and `style` allow a different
width. Long content increases the height. The `theme` prop controls the card
and glow together. The preview uses synthetic levels and needs no audio access.

`EdgeBeam` (`@kiji-kinetics/ui/edge-beam`) is the same engine as a quiet glow
on the bottom edge of the window, in the Kiji colours: apricot at the centre,
lavender beside it, with no drift through other hues. It is fixed across the
foot of the page and takes no pointer. Its `state` sets the motion: while
`waiting`, one dim light travels left and right (2.8 s a pass); while
`hearing`, the glow spikes up a little with `level` (scaled to 90%) and the
light under the band shimmers; while `working`, the light travels faster
(1.1 s a pass); `off` fades it out and stops its frames. The owner chose this quiet
geometry on 7 December 2026, after a brighter one was "too obvious, and
distracting". `VoicePageMark` shows it on each page while voice control is on
and the chat is closed.

The chat composer does not use this engine. Its glow,
`surfaces/portal/ui/features/chat/composer-glow.tsx`, is plain CSS. The
composer sits in a clear 6px frame. `ComposerVoiceBeam` is one oval of the
theme accent behind the composer, so it shows through the frame and under
it: it breathes while voice control listens for the wake phrase, grows and
brightens with the voice while it hears a command, and stays lit while the
command is transcribed. `ComposerGlow` is a light in the theme accent that
crosses the composer's edge while a command is transcribed or the agent works,
and it ends after completion, failure, pause, cancellation, approval or expiry.
They animate only opacity, translate and scale, and with reduced motion the
states only fade. The composer's voice button shows a
microphone while voice control is off, and five bars in a lens shape while it
is on (`wave.tsx`): they ripple while it waits, follow the voice while it
hears a command, and pulse while the command is transcribed.

### Permission requests

`PermissionRequestCard` is a consent card for a permission request, in the
style of an OAuth consent screen. Its header shows two tiles with arrows
between them: who asks (`requester`) and what it asks (`target`, usually the
workspace through `workspaceParty`). Then come the title, the account chip
and the subtitle, the requested permissions, the footnote and the decision
buttons. The inline card stacks these in one narrow column.

`PermissionRequestDialog` is the authorization screen, in a native modal
`<dialog>` (through `syncDialog` and `cancelDialog`). It has two layouts, set
with `layout`:

- `compact`: a narrow sheet with the two tiles, the question, the points in
  a framed list, the footnote and full-width actions. This is the default for
  three items or fewer.
- `split`: a wide card. The two tiles, the question, the account chip and the
  decision are centred on the left; the permissions are on the right, on the
  card's own colour with a hairline between rows. Below 760px wide the card
  stacks, and Deny and Allow come after the list. This is the default for a
  longer request.

Both layouts are modal cards over the dimmed page, with a close button in the
corner. Escape and the close button call `onClose`. A click outside the card
does nothing, because a consent decision is always an explicit button.

When the caller passes a `result` decision, the card shows the answer: a mark
(a check for `allowed`), the title, the message and the caller's actions. The
card resizes from its old size to the short result card, and the result fades
in. Focus moves to the primary action. With reduced motion, the card changes
size at once.

#### Minimize into a toast

Every `PermissionRequestDialog` can minimize into a toast at the bottom right,
so a prompt never blocks the page. The card has a Minimize button beside the
close button. Allow minimizes the card by itself: `onAllow` returns a
`Promise<boolean>`, the toast shows the loading state ("Saving your
decision…") until it settles, then the success (`true`) or the failure
(`false`, with the caller's `error`). A `result` decision shows its own title
in the toast. A click on the toast grows it back into the modal, at any time;
Deny and the other actions stay in the modal.

The card and the toast share one layout morph (`layout-morph.ts`, the FLIP
technique): a surface in the top layer moves and resizes from one box to the
other on the glide spring, while a copy of the old content fades out with a
4px blur and a copy of the new content fades in. Neither real element moves.
The page's dimmed backdrop fades with it. With reduced motion there is no
morph: the modal fades out and the toast fades in.

The toast is `prompt-toast.tsx`. It is drawn in the Portal's one Sonner
stack, which the shell mounts, so prompts and other notices stack together and
several prompts show as several toasts. Its tones are `waiting`, `loading`,
`success`, `denied` and `failure`. Sonner's region is a polite live region,
so each change is announced. Focus moves to the toast when the card
minimizes, into the modal when it grows back, and to the prompt's original
trigger when a settled toast closes. A waiting or loading toast cannot be
swiped away, because it is the way back to its prompt. A settled toast closes
after 5 seconds and closes its prompt with it. If the prompt's component
unmounts while its decision saves, the toast still shows how it ended. On a
page with no toast stack, Minimize leaves the modal open.

`AuthorizationScreen` does not minimize: its one action leaves the Portal for
a provider's sign-in.

Every permission shows: the list never folds and never scrolls inside the
card. A longer list makes the card taller, and the dialog scrolls when the
card is taller than the window. `listHeading` (`asideHeading` on
`AuthorizationScreen`) names the list for screen readers only, because the
title says it on screen. A required item shows as a granted line, not as a checkbox; the "Required" mark
shows only in a list that also has choices. `signedInAs` shows as a chip under
the question, with a menu mark when it has an action.

`AuthorizationScreen` is the same screen for a consent with no choices, such as
a provider sign-in. It is compact by default. The caller passes the list
(`aside`) and one action (`confirm`); the split layout adds a cancel button
(`cancelLabel`) that calls `onClose`. `ConnectConsentDialog` in
`features/integrations` uses it. A screen that opens over a shown connection
sheet stands in for that sheet: the sheet hides on its own backdrop, and the
card grows from the sheet's size while its content fades in. When the screen
closes, the sheet grows back from the card. With reduced motion the two
cross-fade.

The card is presentation only. The caller owns `selectedIds`, `pending`, and
`error`, and does the work in the callbacks. Required items stay checked and
disabled, and `onAllow` always receives them. While `pending` is set,
both buttons are `aria-disabled` and the chosen button shows a spinner, so focus
stays on it.

`decision` has two modes:

- `grant` shows Deny and Allow (labels can change) for a person who can grant.
  `onAllow` resolves `true` when the decision is saved and `false` when it
  failed; the toast shows which.
- `explain` shows the list read-only, a caller message about who must allow
  the request, and up to two caller actions, such as "Stop run" and "Check
  again".
- `result` replaces the list with the answer after a decision, as above.

When the agent asks, name it with `AGENT_NAME` from `src/agent-name.ts`.

```tsx
<PermissionRequestDialog
  open={open}
  onClose={close}
  requester={{ name: AGENT_NAME, icon: <PantryMark /> }}
  target={{ name: "Noix de Beurre", icon: <Croissant /> }}
  title={`${AGENT_NAME} would like to read a public link`}
  subtitle="Only allow this if you trust the request."
  listHeading={`This will allow ${AGENT_NAME} to:`}
  items={items}
  selectedIds={selectedIds}
  onSelectionChange={setSelectedIds}
  decision={{ kind: "grant", pending, error, onAllow: grant, onDeny: deny }}
  footnote={null}
  signedInAs={{ name: "Camille Laurent", action: null }}
/>
```

The preview at `/permission-request-preview.html` shows grant, pending, error,
and explain modes, and opens the dialog in both layouts. A decision in the
dialog shows the result card, and each dialog minimizes into a toast. The
browser journey `scripts/permission-toasts/browser-permission-toasts.js`
proves the toast path in a Portal chat.

### Decision buttons

`DecisionButtons` shows the buttons of one decision that waits for a person:
allow, then refuse. Use it for every place that shows such a decision outside
the `PermissionRequestDialog`: a governed action and an email reply. One kind
of decision has one set of labels in every place, and each place gives its own
classes. The component knows no label: the area that owns the decision keeps
its labels in a public file. A governed action (a commerce change) takes
`GOVERNED_ACTION_ALLOW` ("Approve and apply", then "Apply change") and
`governedActionRefusal`
("Reject", then "Reject change" or "Keep proposal") from
`features/governed-actions/decision-labels.ts`. An email reply takes
`EMAIL_REPLY_DECISION` ("Approve and send", "Edit", "Reject") and
`SELF_TEST_SEND_LABEL` from `features/email-review/decision-labels.ts`. `refuse.confirm` asks one more time before a refusal; the question
waits for the person, and `resetWhenDone` goes back when the refusal ends.
`between` puts a control between the two answers, for example Edit. With `className` the buttons get a group element, and with
`groupLabel` that element has the group role. Without `className` the buttons
join the row of the page. `refuse` is null where a decision has no refusal.

### Drafted messages

`DraftMessageCard` shows a message that the agent drafted for another app,
such as a Slack message or an email. It has the provider mark and a status,
the fields (Workspace, To, Subject), the message with Show more for long text,
and Send, Edit and Discard. An email reply names them "Approve and send",
"Edit" and "Reject" (`sendLabel`, `discardLabel`), as in the Inbox and on the
mailbox page. Nothing is sent until a person selects Send.
`decision` is null for a viewer who cannot send and for a settled draft.
`status` is `ready`, `waiting` (someone else must send it), `sent`,
`discarded`, `expired`, `unavailable` or `unconfirmed`; the last three carry
a message. Each callback returns an error message, or null when the step
succeeded, and the card shows a spinner on the button while it waits.
`edit.revision` is the version of the body on the card. The editor keeps the
revision that it started from. If a newer revision arrives before Save, for
example the agent's revision, the card saves nothing and says that the draft
changed, so a save cannot replace the newer body.

`features/chat/draft-cards.tsx` builds the Slack and email cards and places
each one in the timeline at the time of its draft. The chat preview shows both
at `/chat-preview.html?scenario=drafts&conversation=conv_00000000-0000-0000-0000-000000000001`.

### Kiji mark

`KijiMark` and `KijiIcon` draw the Kiji mark as inline SVG: the katakana キ
(ki) of the Kiji logo pack, three shapes with sharp corners that lean to the
left. The owner chose the キ mark on 2 December 2026 in place of the cat mark,
and the logo pack replaced its drawing on 3 December 2026. `KijiMark` has a
transparent ground and takes the colour of the text, so it reads on a light
surface and on a dark surface. `KijiIcon` puts the white mark on its black
tile.

```tsx
<KijiIcon size={32} label="Kiji" />
<KijiMark className="welcome-mark" />
```

- `label` gives the accessible name. Without it, the mark is decoration.
- `size` sets the width and the height in pixels. Without it, CSS sets them.

`kiji-mark-paths.ts` is generated. To change the shapes, the tiles
or the colours, edit `scripts/brand/build-kiji-logo.mjs` and run it.
`docs/brand/kiji-mark` holds the SVG files and the icon pack;
[the older folder](../../docs/brand/purin-logo/README.md) holds the cat mark.

`PantryMark` is the Portal brand: the sidebar, the sign-in page, the policy
pages and the avatar of the agent. It draws `KijiMark` in the text colour. A
caller's class sets its size; without one, it fills its box.

### Kiji arrow

`KijiArrow` is the hover arrow of the Kiji and Seams sites (the "stripe
arrow"). At rest it is a chevron. When the pointer is on its link or button,
or the keyboard focus is in it, a line draws in behind the chevron and the
chevron moves right. Put it at the end of a link or a button that opens a
page or starts a step: "Continue in chat", a workspace bar, a work row. Do not
use it for a chevron that opens a section or turns a page of a list.

```tsx
<Link to={href}>
  {workspace.name}
  <KijiArrow size={14} />
</Link>
```

- `size` sets the width and the height in pixels; the default is 12. Use 12
  beside 13px text and 14 beside 16px text.
- It takes the colour of the text. It is decoration, so the link or the
  button keeps its own accessible name.
- A touch screen keeps the chevron, because it has no hover. Reduced motion
  shows the end state with no transition.

### Identity tiles

`IdentityTile` is the tile of an organisation or a workspace: its uploaded
logo, or a flat pastel tile with the initials of its name. The colour comes
from the organisation id, so an organisation and all its workspaces have one
colour on every screen, and a rename keeps it. The initials tell two tiles
in one colour apart. The eight colours are the `--pantry-identity-*`
variables in `packages/frontend-themes/pastels.css`, so a theme can change
them.

```tsx
<IdentityTile
  organisationId={organisation.organisationId}
  name={organisation.name}
  logoUrl={logoUrl}
/>
<IdentityTile
  organisationId={organisation.organisationId}
  name={workspace.name}
  logoUrl={null}
  className="console-switcher-avatar"
/>
```

- `name` gives the initials: the first letter of the first two words, so
  "Nuki Inc." shows NI.
- `organisationId` is the organisation's id, also on a workspace tile.
- `logoUrl` is the address of the logo, or null for the colour tile.
- The tile is 32px; a caller's class sets another size, as the Organisations
  page (44px) and the workspace switcher do.
- The tile is decoration: the name beside it is the accessible name.

### Motion

State changes use the spring shorthands from `styles.css`: `--motion-quick`
for icons, presses, and small disclosures, `--motion-smooth` for containers and
layout, `--motion-glide` for shape morphs, and `--motion-exit` for leaving
elements. They scale with `--agent-motion-factor`, so the preview's 10% speed
applies to every component. `spring.ts` holds the same springs as closed-form
step responses; `SpringValue` sums one response per retarget, so an interrupted
motion keeps its position and velocity. A script that plays a theme spring with
`element.animate` reads it through `themeSpring` (`theme-spring.ts`): the
production CSS build writes the durations in seconds (`.34s`), so a bare
`parseFloat` of the token is a thousand times too short there.

Every modal moves the same way (`dialog.css`, `dialog-size.ts`). Open it
with `syncDialog` or `showDialog` and close it with `syncDialog` or
`closeDialog`; then it gets the standard with no CSS of its own:

- It enters over 300ms with an opacity fade, a 4px blur and a 12px rise, and
  leaves over 150ms with a 12px lift (`--sheet-enter`, `--sheet-exit`). The
  rise and lift stop at the edge of the window. The backdrop fades with it.
- When its content changes, it grows or shrinks from the size on screen to
  the new size on the `--motion-smooth` spring, and a new direct child, such
  as the next view, fades in while it resizes. A ResizeObserver follows the
  modal, so a change inside any child resizes it. A new window size moves it
  at once.
- Reduced motion keeps only a 150ms fade (`--sheet-fade`), and the size
  changes at once. Modals are the one exception to the Portal rule that stops
  every transition under reduced motion.

`closeDialog` sets `data-closing` and closes the dialog when its opacity
transition ends. Keep the dialog mounted and its content on screen until
then: `useDialogPresent` and `useHeldWhileClosed` hold a closing dialog's
content, and the `onClosed` callback of `syncDialog` runs after the exit, for
a reset such as the first view. A modal that the caller removes when it
closes, such as `AgentModal`, closes through `closeDialogThen`: it plays the
exit and then calls `close`. `useSyncedDialog` opens and closes a modal from
React state and says when to render its content. An Escape during an exit
belongs to the modal below: the closing modal closes at once, and the modal
below gets the Escape.

Spread `backdropDismiss(close)` on a `<dialog>` that a click outside closes.
It closes only when the press also starts outside, so text that a person
selects past the edge does not close the modal.

Two attributes opt out. `data-own-motion` is for a dialog that moves its own
way: `SideDrawer` slides in from its edge, and the workspace search opens
many times a day, so it only fades in over 150ms. `data-own-resize` is for a
dialog that sizes itself: a `ConnectionDialog` waits until its size holds
still before it enters, and a sheet that opens inside another sheet takes its
place and grows from its size; the permission and sign-in screens grow their
card from one layout to the other.

`changeView(direction, change)` in `view-change.ts` changes one view for
another with a cross-fade of the browser (a view transition): the old view
stays on screen while `change` applies, then fades to the new one. During the
fade the root element has `data-view-change="forward"` or `"back"`. The page
gives its moving part a `view-transition-name` under that attribute and sets
the motion of each direction in its own CSS. `change` runs a moment later.
Reduced motion, a page that draws no frame and a browser without view
transitions get the change at once.

`GlideHighlight` draws one highlight for a whole menu or list. Render it as the
first child of the container with a `target` selector, such as
`[data-highlighted]` for menu items or `[aria-current="page"]` for
navigation. It follows keyboard and pointer changes and layout resizes; its
leading edge rides a stiffer spring than its trailing edge, so it stretches
toward the next item. Theme it with `--glide-highlight-background`,
`--glide-highlight-radius`, and `--glide-highlight-shadow` on the container.
Under reduced motion it jumps. A menu
that holds one fades out as it closes. When the close came from choosing an
item, that item's highlight first dips off and back on over 140 ms, then the
menu fades; the item's action runs on the click, without waiting. Under reduced
motion the menu closes at once.

### Action menus

`ActionMenu` is the dropdown for a list of actions. Pass a `label`, one
`trigger` element (usually a button), and `sections`; each section has a stable
`id`, an optional heading, and items with an `id`, `label`, and `onSelect`. Items
also take an optional `description`, `icon`, `shortcut` (display text only; the
menu does not bind the key), `tone: "danger"`, and `disabled`. `side` and `align`
place the menu against its trigger, and `onOpenChange` runs when it opens or
closes.

A menu that needs its own items, such as a menu with links, a check or a focus
step after it closes, uses the parts of `Menu` from the same entrypoint. They
keep the names and props of the Base UI Menu parts and have the `action-menu`
style. `Menu.Popup` adds the Portal, the Positioner and the gliding highlight.
`Menu.CheckboxItem` and `Menu.RadioItem` draw their check. Each item closes the
menu when a person chooses it, unless `closeOnClick` is false. Do not import
`@base-ui/react/menu` on a page.

A section with `choice` is a set of choices, such as a playback speed: each
item's `id` is a value, the item whose `id` equals `choice` has a check, and a
screen reader hears radio items. A section's `note` is a quiet line under its
items, such as the keys of the menu.

```tsx
{
  id: "speed",
  choice: String(speed),
  items: [30, 120].map((value) => ({
    id: String(value),
    label: `${value}×`,
    onSelect: () => setSpeed(value),
  })),
}
```

```tsx
<ActionMenu
  label="Order actions"
  trigger={<button type="button">Order actions</button>}
  sections={[
    {
      id: "actions",
      label: "Actions",
      items: [
        {
          id: "export",
          label: "Export orders",
          description: "Download tomorrow’s production sheet",
          icon: <Download />,
          shortcut: "⌘E",
          onSelect: exportOrders,
        },
      ],
    },
  ]}
/>
```

It is built on the Base UI menu, so arrow keys, typeahead, Escape, and
focus return work as usual. One `GlideHighlight` follows the active item.
Choosing an item runs `onSelect` on the click, blinks that item's highlight, and
fades the menu out. `CrmTable` uses it for row actions and footer calculations.
The **Action menu** section of the preview shows sections, icons, shortcuts, a
danger item, and a disabled item.

### CRM tables

Import `CrmTable`, `CrmColumn<Row>`, and the optional `CrmIdentity`, `CrmTag`,
`CrmProgress`, `CrmBar` and `CrmSparkline` cells from this entrypoint. `CrmBar`
draws a value with a bar of its share of the column (Costs & margins uses it
for the spend of each ingredient); its tone `second` is the second series of a
cell that compares two bars, and a column's `headerNote` holds the key of such
a cell. `crmHeatBackground(fraction)` gives the
fill of a heat cell in a grid of numbers. `summaryRows` (`CrmSummaryRow`) adds
fixed rows under the calculation row, such as the margin of each product under
an ingredient grid; `hideCalculations` leaves the calculation row out when the
summary rows give the totals. The table is generic:
it has no product, order, customer, or backend dependency. Each column supplies
a stable `id`, `label`, and `render(row, index)`; the index follows the displayed
sort order. Text and number columns also supply
`value(row)` for sorting and calculations; display columns do neither.

```tsx
const columns: readonly CrmColumn<Product>[] = [
  {
    id: "name",
    label: "Product",
    kind: "text",
    value: productName,
    render: productName,
  },
  {
    id: "price",
    label: "Price",
    kind: "number",
    value: productPrice,
    render: productPriceCell,
    format: formatPrice,
  },
];

<CrmTable
  label="Products"
  rows={products}
  columns={columns}
  rowId={productId}
  rowLabel={productName}
  initialPinned={["name"]}
  selection={{ selectedIds, onChange: setSelectedIds }}
/>;
```

Use stable, unique row and column IDs. Pass filtered/paged rows from the caller:
sorting, footer calculations, and select-all apply to the supplied rows only.
Controlled selection preserves IDs outside that view. Omit `selection` to hide
checkboxes; optional `actions` provide accessible row-menu callbacks.
Use `isRowActive(row)` to highlight the record open in a detail panel,
`onRowClick(row)` when clicking a row selects it, and `renderExpandedRow(row, index)`
to render an inline full-width (`colSpan`) detail panel directly beneath a row
without affecting column sorting or footer calculations. Columns can set `align: "end"`
for formatted quantity cells, `minWidth` (down to 40px) for compact spreadsheet
columns, `headerClassName`, and `cellProps(row, index)` for cell attributes such
as `data-cell-key` and multiplayer peer outlines. Pass `initialCalculations` to
seed default footer calculations (`"sum"`, `"average"`, `"count"`, `"unique"`).
Sorting cycles ascending → descending → source order, with nulls last.
Widths and pinning are local UI state; mount with a different React key for a
different dataset/schema. Resize by dragging or focusing a separator and using
Left/Right (16px), Home (minimum), or End (maximum).

Sort and pin icons cross-fade with scale and blur. Sorting and filtering animate
existing rows with a maximum 8px shift over 160 ms, with a 0.5px settle.
Reduced motion keeps updates immediate. Frozen columns gain a continuous
viewport-level shadow only while content is scrolled underneath them.
Compact custom scrollbars appear on hover, keyboard focus, and scrolling;
touch devices keep them visible. Drag either thumb or click its track to scroll.
The 4px thumbs overlay the interior edges, reserving no gutter space.
The focusable viewport retains native keyboard and touch scrolling.

The Product and Order fixtures at `/agent-components-preview.html#crm-preview`
demonstrate filters, selection, actions, calculations, custom cells, and empty
results. Products, inventory, orders, saved commerce collections, and the email
inbox use this table with their existing filters, pagination, record links,
detail panels, and governed status controls. Commerce quantities use display
columns to retain exact source formatting and units.

### Sheet grids

`SheetGrid` is a `CrmTable` drawn as a spreadsheet: it takes the same props, and
its cells are dense, fill their column and have one hairline edge. Build an
editable cell as a `.sheet-cell` around one control. The control carries
`data-sheet-row` (the row index) and `data-sheet-col` (the column id) and calls
`handleSheetKeyDown(event, row, column, commit?)` on a key, and the cell calls
`handleSheetCellMouseDown` on a press, so that a press anywhere in the cell
selects its control. `readonlySheetCell(row, column, label, content, align?)`
makes a cell that the keys reach and nobody types in, such as a total. Read
what a person typed in a text cell or a sheet bar with `typedCellText(raw)`: it
trims the text and makes the full-width digits and signs of a Japanese input
method plain.

The keys are those of a spreadsheet: Enter and the down arrow go down,
Shift+Enter and the up arrow go up, the left and right arrows go across, and Tab
wraps to the next row. In a field that starts with `=` (a formula), the left and
right arrows move the caret until it reaches an end of the text. The moves stay
inside the table of the cell and skip a disabled control.

The cell modifiers are `is-readonly`, `is-compact`, `is-select` and
`is-align-start`; `is-target` marks the cell that a formula bar edits. The
colours are the `--sheet-*` tokens of the grid, from the Portal tokens of the
theme. A page that draws the sheet on another ground sets `--sheet-bg` on the
grid, as the recipe sheet of Kitchen does. The Costs & margins workbook, the
recipe sheets and the Books workbook use it.

A field that fills its cell is an `input.sheet-cell-field` (`is-number` aligns
an amount to the end), and a select in a cell takes `sheet-cell-select`. A long
list in a cell is `Select.Search` with its `cell` prop (the row, the column and
the key handler), so that the keys reach it.

`SheetBar` is the bar above a grid: the address, the row and the column of the
selected cell, a field with its value, a note, and the actions of the row.
`SheetHistoryButtons` are undo and redo beside the actions of the page, with
an optional "Back to default" that shows while a change is not saved. `useSheetHistory(initial)` keeps a draft with
its history: `change(next, group)` adds a step, and changes of one `group`
after each other, such as the keys typed in one field, are one step.
`sheetHistoryKeys(history, enabled)` is the key handler of the frame (⌘Z,
Shift+⌘Z, Ctrl+Y), and `sheetHistoryStep(event)` reads those keys for a page
that keeps its own history, as Costs does. The small buttons of a sheet take
neither the height nor the ring of a Portal button.

### Reads and writes

`useLatestRead` and `useMutation` are the one way to read and to change a
record in a Portal component. The request itself is a function in the request
module of the feature, for example `features/devices/requests.ts`: it calls
`controlRead` or `controlMutation`, parses the answer, and fails with an error.
A component file calls no function of the control client;
`pnpm lint:portal-requests` refuses a new call. The Devices page, the order
queue, Payments, Payouts and the order timeline use the hooks.

`useLatestRead(read, options)` reads when the page opens and on `reload()`.
Its `read` is `loading`, `failed` (no answer yet) or `ready` with the value,
the time of the answer, and `stale` when a later read failed. A timed read also
gives `oldSince`: the time of the answer once the page must say that it is old,
else null. That is after a failed read and a minute at least, so one lost
request shows no warning, or after two timed reads with no answer. An answer that
arrives out of order is dropped, so the page never shows an older answer after
a newer one. The answer of `reload()` also replaces each read that started
before it. Call `reload()` after a write: a poll that started before the write
cannot then show the old record. `retry()` reads again and shows `loading`
until the answer, for a "Try again" button.

- `read` gets an `AbortSignal`. The signal ends when the page closes, when
  `read` changes, and when a later read made this answer useless. Pass it to
  `controlRead`, and the request stops then. A read that the Portal starts
  early (`early-reads.ts`) passes no signal, because a read with a signal is
  not shared.
- `everyMs` reads again on a timer, and at once when the connection comes back
  after a failed read. `pauseWhenHidden` starts no timed read while the tab is
  hidden; a tab that comes back reads at once when it missed one.
- `reloadOn` reads again when its value changes, and keeps the answer on
  screen meanwhile. A new `read` function starts again from `loading`.

```tsx
const readList = React.useCallback(
  (signal: AbortSignal) => readDevices(organisationId, signal),
  [organisationId],
);
const { read, reload, retry } = useLatestRead(readList, {
  everyMs: 15_000,
  pauseWhenHidden: true,
});
```

`usePeriodRead(control, read, options)` is `useLatestRead` for a page with a
period picker: it reads the window of the period in view and gives the
`TimeLanesStatus` of the read.

- The tab keeps each answer under `options.record`, which names what the reads
  answer and for whom (`payments:<organisation>`). A period that was read in
  the last five minutes shows its answer at once, also after the page closed
  and opened again. The hook reads it again when the answer is older than two
  seconds. A failed read drops the kept answer and shows the failure. The
  answers go with `forgetControlReads`.
- With `options.empty`, an empty day opens the week and an empty week opens the
  month, until a person chooses a period. The status stays `loading` meanwhile,
  so the page shows no empty shorter period. A page that holds its records
  calls `useWiderWhenEmpty`, which changes the span before the browser paints.
- `TimeLanesFrame` shows the skeleton only for the first read. While a later
  period loads, the view of the period before stays, inert, and dims when the
  read takes longer than 180 ms. The toolbar keeps its summary and its Fit
  control, so a change of period swaps the view one time.

`useMutation(write, settled)` runs one write for each key at a time, for
example one order on the queue. The state of a key is `idle`, `running` or
`failed` with the error, and `busy` says that a write runs for any key. Each
attempt has its own idempotency key, which the hook gives to `write`. A second
`run` for a key while its write runs sends nothing and answers `busy`.
`settled` runs after each attempt, before the key is `idle` again, so the
button stays busy until the page has read again. A page with one write at a
time uses one constant key. A write is not stopped when the page closes.

```tsx
const advance = useMutation(
  (action: OrderQueueAction, idempotencyKey: string, fulfillmentId: string) =>
    advanceOrder(organisationId, fulfillmentId, action, idempotencyKey),
  reload,
);
const state = advance.state(entry.fulfillmentId);
<Button
  disabled={state.kind === "running"}
  onClick={() => void advance.run(entry.fulfillmentId, "ready")}
>
  Ready
</Button>;
```

The Organisation settings keep their writes in the `MutationLedger` of the
shell (`mutation-state.ts`), which also refuses two different writes of one
scope. It is the state of the `Portal` class, so those pages do not use
`useMutation` yet.

`controlMutation` and `controlUpload` forget every shared read when a write
starts and when it ends. A caller that reads after the write gets a new read,
not a read that started before the write or while it ran.
