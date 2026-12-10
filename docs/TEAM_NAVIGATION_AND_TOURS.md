# Team navigation, tooltips and guided tours

Engineering reference. The owner of a team must never be lost: every tab says where it leads and
what the place is for, and every view can be walked through, element by element.

## Where things are

| Piece | File |
| --- | --- |
| Order and groups of the navigation, and what gives way when a bar is too narrow | `src/services/company/workspaceNavigation.js` (`workspaceNavigation`, `NAVIGATION_GROUPS`, `rowLeavingOrder`, `toolbarGivingWay`) |
| What each view is for | `src/services/company/guide/viewGuide.js` (`VIEW_DESCRIPTIONS`) |
| Tooltip | `src/services/guide/tooltip.js` (`vTip`, registered once in `src/renderer.ts`) |
| Fitting a bar to its width | `src/services/company/guide/fitRow.js` (`createFit`) |
| Menu of what a bar has no room for | `src/components/company/OverflowMenu.vue` |
| Tour engine | `src/services/guide/tour.js` (`startTour`) |
| Tours | `src/services/company/guide/tours/` (`index.js` and one file per group of views) |
| What was seen | `src/services/guide/tourMemory.js` (the profile's settings, key `guide.tours`) |
| Tours of the views outside the teams | `src/services/guide/tours.js` (`APP_TOURS`), words in `src/i18n/guide.js` |
| Styles | `src/assets/guide.css` (tooltip and tour card), `src/components/company/company-guide.css` (team bars) |
| Guard for the whole app | `scripts/guide/` (`views.mjs`, `inspect.mjs`, `dynamic-keys.mjs`), `scripts/check-guide.mjs` |

The engine and the tooltip are plain DOM modules with no framework and no network; the Vue
directive only wraps the tooltip. The modules under `src/services/company/guide/` with the same
names re-export them, so the team screens import them unchanged.

## Rules held

- **Navigation.** `workspaceNavigation()` is the single source of the order. Each item has an
  icon, a label and a `group`: `work` (the team's work, in the order of a day), `owner` (what
  waits for the owner), `help` (getting started, operations settings), `team` (the dock). No
  destination appears twice and no tab is icon-only. The dock names every view when there is
  room and only the current one when there is not.
- **Narrow windows.** No bar wraps, overlaps or scrolls sideways: a row that scrolls hides what
  matters and a plain mouse wheel cannot move it. A bar that is too narrow loses one thing at a
  time until it fits (`createFit`), in an order fixed by a pure function. In the view row
  (`rowLeavingOrder`) help and settings leave first, then Results, then the work tabs from the
  last; the current tab and what waits for the owner leave last. What left is in the "Plus" menu
  at the end of the row, with its name, its sentence and its count; the menu shows the sum of the
  counts it hides. In the toolbar (`toolbarGivingWay`) labels go before teams: the state becomes
  its dot, then import, home and new become icons with their name in the tooltip; only then do
  teams go to the "Autres équipes" menu, the open team last. Team chips share the room between
  104 and 220 px.
- **Tooltips.** One element for the whole app, shown after a short hover and at once on keyboard
  focus; it leaves on Escape, click or scroll (one opened by keyboard focus follows its control
  through the scroll that focus causes), never covers its control, and is linked with
  `aria-describedby`. It is drawn in the top layer, so it shows inside a modal dialog. Content: a
  name (for an icon-only or truncated control), one sentence, and what a badge counts. Use
  `v-tip`, not `title=`: the directive removes a native title and names a control that has none.
- **Tours.** A step points at a real element through its `data-tour` attribute. A step whose
  element is absent is skipped; with none present, one centred card says what the view is for.
  The page behind takes no click and no key, so a tour cannot write, send or delete. The total a
  card states never changes during a run: while a step that opens something is still ahead, the
  card gives the step number alone. A tab that sits in the "Plus" menu is not on the page, so its
  step is skipped, and the navigation tour has a step for the menu itself. A step with
  `click: true` lets the highlighted control through, and "Next" does that click itself: it is
  allowed on navigation only (a tab, a sub-tab, a panel opener).
- **Invitation.** The first opening of a team invites the navigation tour, then each view its
  own, once, as a line in the page (start, later, do not offer again). Nothing opens by itself.
  The header's "Visite guidée" button starts the current view's tour; "Bien démarrer" lists them
  all with seen or not seen.
- **Tours and dialogs.** The tour layer is in the top layer too. A tour does not start while a
  modal dialog is open, and ends when one opens.
- **Memory.** One record per tour for the whole app, in the profile's settings: seen, dismissed, or
  later with its day. A tour put off is offered once more after seven days, then never again.
  Seen is written at the end, or on closing after step 2. Entries of `bz.tours.v1` are carried
  over once. Nothing depends on the app version.

## Adding a view

1. Add it to `workspaceViews` (or `maintenanceViews`) and place it in a group in
   `workspaceNavigation()`.
2. Add its sentence to `VIEW_DESCRIPTIONS` under the same key: this is the tab's tooltip and the
   tour's centred card.
3. Put `data-tour="<view key>-<what>"` on three to six real elements of its template: a list, a
   filter row, a main button, a sub-tab. Names are unique in the app. On a child component's tag
   the attribute reaches the child's single root element.
4. Add its steps to a file in `tours/` (`{ target, title, text, click? }`, French sources, title
   up to 40 characters, text up to 200). `click: true` only on a target named `…-tab-…` or
   `<view key>-open-…`, and only when the control navigates and changes no data.
5. Add every new string to the operations catalog in the seven languages.

`npm run test:company` fails when a view has no description or no tour, when a step's target is
in no template, when a click step is not navigation, when a text is too long, or when a string is
missing in a language.

## Views outside the teams

Every Vue file belongs to one entry of `scripts/guide/views.mjs`: a view, a dialog or shared
pieces, with its state. A swept view has a tour of three to six steps in `APP_TOURS`, a tooltip on
every icon-only control and every control that can be disabled, no native `title`, a name on
every control and field, and no words without a catalog entry. Every other entry says why it is
not swept yet, and what it still owes may only go down: `node scripts/check-guide.mjs` reports it
per view, and `--write` lowers `test/fixtures/guide-baseline.json` (it never raises a count). The
legacy bridge takes no new phrase.

Only the catalog calls (`$t`, `$tc`, `$te`, `t`, `tc`, `te`, `i18n.t`, `i18n.tc`) translate. A swept
view also owes:

- no words given to `$ui`, `ui`, `operationText` or any other helper, which shows the English it
  is given wherever its phrase is missing;
- no words in either branch of an expression, or in a prop, static or bound;
- no Bulma class: its look comes from `src/assets/bulma-compat.css`, which stands in for Bulma
  (once loaded from a CDN) only until the last view that wears the class is swept.

A key held in data (`$t(row.label)`) or put together (`` `agentScreen.${missing}` ``) is declared
in `scripts/guide/dynamic-keys.mjs` with every key it can be. Each declared key must be written in
the file and exist in the seven languages.

The "Guided tour" control in the activity bar starts the tour of the view on screen
(`VIEW_TOURS`), or the app's own (`shell`) where the view has none yet. The one invitation of an
app start offers the app's tour first, on any view; once it was seen, declined or put off, each
view offers its own (`invitationFor` in `src/services/guide/tours.js`).

## Tests

- `test/company-workspace-navigation.test.mjs`: order, groups, labels and duplicates per team type.
- `test/guided-tours.test.mjs`: descriptions, tours, anchors, click rule, languages, placement, memory.
- `test/guided-tour.browser.test.mjs`: the engine and the tooltip on a fixture page in Chrome
  (spotlight, keyboard, skipped step, click step, persistence, narrow width, both themes, over a
  modal dialog).
- `test/guide.test.mjs` (`npm run test:guide`, with `guided-tours.test.mjs`): the guard above.

## Known limits

- A tour runs on the view as it is: on an empty team, steps about lists that have no rows are
  skipped, so a tour is shorter there.
- A step is not re-anchored when its element is replaced while it is shown; the next step is.
- Tooltips inside the views (role cards, table actions) still use `title=`; only tabs, sub-tabs,
  the dock, the toolbar and the header use the shared tooltip.
