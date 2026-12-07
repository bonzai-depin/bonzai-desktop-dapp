# BonzAI Interface System

BonzAI is a focused creative and operational workspace. Its interface should feel refined, capable, and calm across Desktop, Web, and BonzAI+.

## Sources of truth

| Path | Purpose |
| --- | --- |
| `src/assets/tokens.css` | Shared spacing, size, radius, color, and elevation tokens |
| `src/assets/themes.css` | Light and dark semantic theme values |
| `src/assets/fonts/fonts.css` | Bundled typefaces and font declarations |
| `src/services/theme.service.js` | Theme selection and persistence |

Use semantic tokens instead of introducing view-specific color systems. A new token must represent a reusable role, not a one-off visual preference.

## Typography

- Use the bundled BonzAI type system consistently.
- Product branding uses the established BonzAI display face and proportions; never stretch the logo or wordmark.
- View titles are concise and sized for product software, not marketing pages.
- Labels, buttons, table headers, and metadata remain compact and scannable.
- Numeric metrics use the BonzAI brand face (`--bz-font-metric`, condensed black italic). Mark new metric values with `bz-metric`; code, addresses and editable inputs keep their own typography.
- Model names use their canonical display casing outside downloads. Downloads display lowercase category labels instead of model names or filenames; case-sensitive remote URLs remain unchanged.
- Use normal letter spacing. Avoid all-caps paragraphs and oversized bold text in chat output.

### Type scale

Eight sizes, defined in `src/assets/tokens.css`. Nothing a person reads is set below 12px.

| Token | Size |
| --- | --- |
| `--bz-type-12` | 12px |
| `--bz-type-13` | 13px |
| `--bz-type-14` | 14px |
| `--bz-type-16` | 16px |
| `--bz-type-18` | 18px |
| `--bz-type-20` | 20px |
| `--bz-type-24` | 24px |
| `--bz-type-28` | 28px |

A style names a role. The role gives the size and the line height together.

| Role | Size token | Line height token | Use |
| --- | --- | --- | --- |
| View title | `--bz-type-view-title` (28) | `--bz-leading-view-title` (1.2) | The one title of a view |
| Section title | `--bz-type-section-title` (20) | `--bz-leading-section-title` (1.3) | A group inside a view |
| Item title | `--bz-type-item-title` (16) | `--bz-leading-item-title` (1.4) | A card, a row, a dialog heading |
| Lead | `--bz-type-lead` (18) | `--bz-leading-lead` (1.5) | The first sentence a view opens on |
| Reading | `--bz-type-reading` (16) | `--bz-leading-reading` (1.6) | Sentences meant to be read: a brief, a draft, a chat answer |
| Body | `--bz-type-body` (14) | `--bz-leading-body` (1.55) | Default text and inputs |
| Label | `--bz-type-label` (13) | `--bz-leading-label` (1.4) | Buttons, field labels, table headers, navigation |
| Meta | `--bz-type-meta` (12) | `--bz-leading-meta` (1.4) | Dates, sources, counts beside a label |
| Metric | `--bz-type-metric` (24), `--bz-type-metric-dense` (18) | `--bz-leading-metric` (1) | Figures in the brand face (`bz-metric`) |

On team screens (`src/components/company/`) font weights and line heights are held by the same ratchet as sizes and spacing: `node scripts/check-design-scale.mjs` counts every `font-weight` and `line-height` not taken from a token, and the count only goes down. A stylesheet listed under `clean` in `test/fixtures/design-baseline.json` has none left and must stay so; `company-brief.css` is the first.

Weights: `--bz-weight-regular` (400) for text, `--bz-weight-strong` (600) for the one emphasis level, `--bz-weight-light` (100) for display only. Fira Sans is bundled in the 100 and 400 cuts: 500 renders as 400, and 600 and above are drawn from the 400 cut, so intermediate weights do not exist. Running text is at most `--bz-measure` (72ch) wide.

The older `--bz-size-*` and `--bz-line-*` tokens remain until each screen is moved to the roles. Do not use them, or a literal size, in new code.

### Spacing

Spacing uses the `--bz-space-*` scale only.

| Token | Size | Use |
| --- | --- | --- |
| `--bz-space-1` | 4px | Between an icon and its label; inside a chip |
| `--bz-space-2` | 8px | Between controls in a row; a label and its field |
| `--bz-space-3` | 12px | Padding of a compact control or row |
| `--bz-space-4` | 16px | Padding of a card; between items of a list |
| `--bz-space-5` | 24px | Between groups inside a section; the page gutter |
| `--bz-space-6` | 32px | Between sections |
| `--bz-space-7` | 48px | Around an empty state |
| `--bz-space-8` | 64px | Page-level breathing room on wide screens |

Related things sit closer than unrelated things: the gap inside a group is always smaller than the gap between groups. A 1px or 2px value for a border, an outline or an optical nudge is not spacing and stays literal, negative or not. A control's height is built from the scale: `calc(var(--bz-space-6) + var(--bz-space-2))` for a 40px field or icon button.

### Radii

Corners use the `--bz-r-*` scale only: `--bz-r-xs` (4px), `--bz-r-sm` (6px) for buttons, fields and chips, `--bz-r` (10px) for icon buttons and focus rings, `--bz-r-lg` (14px) for panels, `--bz-r-pill` for pills. A circle is `50%`.

`npm run test:design` counts the hard-coded font sizes, spacing values and corner radii per product area against `test/fixtures/design-baseline.json`, the `font` shorthand and negative lengths included. A count may only go down, and a file listed there as clean holds none.

## Color and contrast

- Build every component from semantic foreground, surface, border, accent, success, warning, and danger roles.
- Body and secondary text must remain readable on both themes. Do not place low-contrast gray text on a dark surface.
- Accent colors indicate selection or action; they are not decoration.
- Reserve warning and danger colors for states with matching meaning.
- Avoid gradients, ornamental glow, and strong shadow unless the product content itself requires emphasis.

## Layout

- Main views use `bz-page-content` on exactly one padding owner and `bz-page-header` on their title/actions row (`src/assets/page-layout.css`). Benchmark is the reference. Use the shared responsive page gutter, a 52px icon tile, one `bz-h1`, an optional uppercase `bz-eyebrow`, and trailing actions. Never repeat the title in the eyebrow. Omit generic explanatory subtitles. Chat places its model name immediately beside the Chat title. Creation-stage labels share the global `agent-stage-label` style across child components. Chat shells apply the same gutter inside their own scroll region. Do not override these dimensions in individual views.

- Product navigation stays predictable and stable.
- Prefer unframed sections and clear dividers. Cards are for repeated items, framed tools, and modals, not every section.
- Do not nest cards.
- Keep operational views dense enough to scan while preserving clear spacing between groups.
- Use one primary action per context. Secondary actions should be visually quieter.
- Controls must not resize when labels, icons, counters, or loading states change.
- Long text wraps without overlapping adjacent controls.

## Components

- Use familiar icons for icon actions and provide tooltips when meaning is not obvious.
- Use segmented controls or tabs for modes, switches for binary settings, and inputs or steppers for numeric values.
- Buttons use semantic variants consistently. Avoid arbitrary colors and oversized calls to action.
- Empty states explain what is missing and provide the next valid action.
- Download requirements use the shared `DownloadRequirement.vue` component wherever a missing model blocks a workflow. Keep them visually prominent with the shared accent edge, tinted surface, and download icon. Use the BonzAI brand font for headings and percentages. Show lowercase download categories with crate icons, sizes, progress, actions, and errors; never model names or filenames; omit model descriptions and performance prose. Active downloads offer cancellation and omit the redundant per-row “downloading” status. In agent creation, the panel spans the workspace above the form and preview card.
- Modals focus on a single decision and retain the visual language of the surrounding view.

## Conversation

Companion and company chat share the same visual foundation:

- round avatars where available;
- readable message width and compact Markdown typography;
- durable links to work products and artifacts;
- bidirectional scrolling with an explicit jump-to-latest control;
- initial scroll to the latest message;
- automatic scrolling only while the user remains near the latest message;
- restrained directional entrance motion for new messages;
- visible team or role context where multiple agents participate.

Chat is an operating surface, not decoration. Results, decisions, evidence, and deliverables must remain inspectable after the conversation advances.

## Motion and accessibility

- Motion communicates state, continuity, or spatial change. Avoid ornamental animation.
- Respect reduced-motion preferences.
- Preserve keyboard navigation and visible focus states.
- Icon-only controls require accessible labels.
- Do not rely on color alone to communicate status.
- Use sufficient hit areas for pointer and touch interaction.

## Review checklist

Before merging interface changes, verify:

1. Light and dark themes use the same semantic hierarchy.
2. Text contrast, focus states, and keyboard flow are usable.
3. Loading, empty, disabled, error, and long-content states are intentional.
4. The view works at common desktop widths and constrained layouts.
5. No logo, image, button, tab, or text label is distorted, clipped, or overlapping.
6. The implementation reuses the shared tokens and existing components where appropriate.
