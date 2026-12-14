# Website style reference

Audited: 2026-12-03. Reference for the application overhaul; update when an intentional shared style change is accepted. This records the existing design and reusable code. It does not authorize a theme redesign or a broad CSS refactor.

## Guide structure and upkeep

This file is the main style reference: shared direction, tokens, typography,
CSS APIs, interactions, and links to implementation examples. Detailed component
guides live in linked files:

- [Modal style guide](styles/MODALS.md): dialog shells, colors, headers, fields,
  buttons, close controls, and interaction states.
- [Entity asset files](styles/ENTITY_FILES.md): multi-file review, role lists, bounded
  previews, upload states and responsive file details.

The guide is maintained manually in the repository. It is not generated from
CSS, and screenshots are review captures rather than an automatically updated
component gallery. The theme and shared Sass modules implement the styles;
`AppModal` implements the shared form/detail shell, while component-local Sass
still implements some repeated recipes, including Upload/Manage shells.
Documentation does not enforce visual consistency by itself.

When an intentional shared style change is accepted, update its implementation
and the relevant guide together. Keep cross-cutting rules here and detailed
component recipes in linked guides; link to shared tokens instead of copying
the color inventory. Record existing exceptions separately from recommended
patterns. Refresh screenshots when needed to illustrate an accepted change.

## Optimistic interactions

Use optimistic updates for reversible organization actions: collection pinning,
ordering and moves, plus schematic moves between collections. Apply the visible
change immediately, then save it. Successful saves stay silent. On failure,
restore the previous visible state and show one error popup. Keep unrelated
memberships, filters, selection, and other accounts' state intact. If a network
failure leaves the DB outcome unknown, restore local UI and require a reload or
review before retrying; a local rollback does not prove the DB rolled back.

Do not wait for a follow-up refresh before showing the change. Protect pending
updates from stale reads, then reconcile counts and pagination with the server
after a confirmed save. Keep explicit confirmation for destructive actions;
optimistic organization does not make permanent deletion reversible.

Successful schematic-link and FAWE command copies do not show success popups. Keep existing inline copy feedback and failure messages. Card preview/favorite/menu controls retain 40px targets with 42px center spacing.

Native schematic-file drags over Library show a pointer-transparent dashed overlay. Single-file drops open the existing upload review; open dialogs keep their own drop handlers. Collection preselection remains editable. Internal asset/folder drags do not show the upload overlay. Multiple schematic files enqueue sequential background uploads without opening a modal or showing a preview. The navbar upload control sits before the notification bell, with desktop progress and a compact mobile count/ring. Its closable nonmodal panel uses a labeled region without trapping focus or locking scrolling. Closing it leaves uploads running; Stop after current file is a separate action. Completion notifications appear bottom-right with Review uploads; results remain available from the navbar until Finish acknowledges them. User-opened review/edit uses `AppModal`. Queue files/results remain in memory for the current authenticated session only; reload/tab closure stops unfinished work.

Batch review uses one scoped `AppModal`: independently collapsible Uploaded/Failed groups on the left (both initially open), with animated list resizing and reduced-motion support, a small selected-only 3D preview with Name/Description on the right, the existing upload-page TagsInput/CollectionsPicker fields, and a fixed Previous/Next + Finish footer. Status text is green for uploaded, red for failed, gray for not processed/deleted, and amber for pending/unconfirmed. Mark for deletion/Undo use normal secondary buttons; actual deletion keeps its confirmation. Standard desktop sizes fit without right-pane scrolling; mobile uses an Items chooser and contained scrolling with a reachable footer. Closing preserves drafts and active saves. There is no redundant count line or Dismiss results action. Completed navbar clicks open review directly; progress popovers appear only during upload work. Successful Finish removes that reviewed batch, hiding the navbar control when none remain; failed saves keep drafts and access. Completion toasts have a heading, aligned nonzero status counts and a separate action row. Old completion toasts are dismissed when opening their review; an open review uses inline save outcomes instead of redundant save popups.

## Reference priority

Current accent candidate follows the user's green folder example for text and
outline. All action surfaces match: neutral elevated surface at 55% opacity,
65% on hover. Primary accents use green content and a muted green border that
brightens on hover. There is no separate green-tinted or darker primary surface.
The inline filter clear X uses the neutral background and secondary hover border. Rules live in `src/global/buttons.scss`; explicit primary
actions use `ui-button-template--accent`. The theme assigns default/filled actions
the `app-button--accent` intent. Destructive states stay red.

Secondary actions retain the liked Details/Upload/Manage recipe: light text/icons,
dark elevated surface, neutral outline, slightly lighter gray hover. The filter clear X shares the secondary surface and stronger neutral border on hover. Back arrows use
`ui-icon-button-template--neutral`. Selected pagination keeps white numbers and a
green outline. Navigation/sidebar item recipes, focus rings, disabled/loading
feedback, and the compact collection hover glow remain in place.

Inline schematic filters now replace the Filters trigger/modal: search, tags, and
collections share one aligned, label-free header row with 36px controls and 8px
gaps. Selected pills scroll within the fields instead of increasing their height.
On phones, search takes the first row; tags/collections and the clear X share the
next row. Accessible names remain on all fields. A neutral X clears
all filters and the search draft. It stays visible, grayed out and disabled when
no filters are set. The
filter tag picker omits its management link. List rows omit the redundant Get
button; row click/keyboard copy remains. Touch card actions use a visible ⋯ button immediately
left of the bottom-right 3D preview button. Both share the same 40px icon-button
recipe, background, scale and hover states. The ⋯ opens the existing card context
menu. Hide ⋯ for hover-capable fine pointers; keep it visible when any coarse
pointer is available, including touch-capable PCs. Use input-capability media
queries rather than OS or screen-width detection. Desktop right-click and
keyboard menu access remain. Opening a card menu does not focus/highlight its
first item; hover or explicit arrow-key navigation highlights the chosen item. Rows keep direct action buttons without an extra ⋯
or context menu.

Rendered reference: [modal actions](previews/accent-buttons.png). The older
[Filters trigger capture](previews/filter-buttons.png) predates inline filters. Captured from an isolated
browser with mocked data; CSS remains the source of truth.

Manage uses Upload's header gradient, spacing, and border.
Bulk schematic Delete/Remove uses `ActionConfirmModal`. Add/Move collection dialogs
reuse Upload's modal shell, header, field classes, and shared action-button recipes;
the destination dropdown uses the existing collection-picker styles.
Collection Details, New Collection, collection editing, schematic editing,
and the mobile navbar menu use centered `AppModal` dialogs. The Library
collection tree retains its desktop sidebar and mobile navigation drawer. Move
Collection shares the modal header gradient, field styles, and primary/secondary
button recipes. Collection editors omit a redundant back arrow beside the title;
main content navigation remains. Collection-empty panels use `--bg-surface` at
65% opacity, matching the Library folder sidebar instead of a lighter elevated
surface.
Back-to-top uses a 44px rounded square, 12px corners, an opaque dark elevated
surface, 2px neutral border, light up arrow, and neutral hover/focus feedback.
It has no green border or fill.
Hovering a selected Manage item previews removal with a red X and red checkbox
outline/surface; leaving restores its checkmark without changing membership.
Studio Tags search sits below the optional creation form, full width inside the same panel; members retain
search access. Hovering a tag delete button highlights only that button.

Filters keeps an accessible clear X, disabled while no filters are active. Clearing also
resets an uncommitted search draft. The X shares the action-button background.
Collection tiles above assets are compact (40px minimum height), with a folder
icon/name and no heading or chevron. Collection tiles, cards, and rows use a small
hover glow: `0 2px 6px` at 8% accent opacity. Empty child-collection strips are hidden.

1. User direction: follow **Browse Schematics**, especially its dark row view and compact outlined action buttons. Tags now follows that identity. Rename/delete actions use icons, and list scrolling leaves search and creation controls fixed.
2. Existing shared tokens, Sass mixins, and components below.
3. The active page being extended, including its responsive and interaction behavior.

Use [BrowseSchematics](../src/pages/browse_schematics/BrowseSchematics.tsx), [schematic-row.scss](../src/pages/browse_schematics/components/schematic-row.scss), [schematic-card.scss](../src/pages/browse_schematics/components/schematic-card.scss), and [tags.scss](../src/pages/tags/tags.scss) as primary examples. Do not copy styles from `src/pages/profile/legacy/` or treat older hardcoded renderer colors as new design tokens.

Phase 2 follows this direction in [Library.tsx](../src/pages/library/Library.tsx) and [library.scss](../src/pages/library/library.scss): same background, surfaces, border colors, side-panel dimensions/transitions, and card action mixins. Folder links add an accent outline/soft tint for the active location; breadcrumbs use existing text tokens. Embedded pages use available height, with collection metadata in a centered modal. On phones, schematic rows wrap existing actions rather than clipping them. No new palette, font stack, or asset-card redesign was introduced.

## Style sources and loading

| Source | Responsibility |
| --- | --- |
| [main.tsx](../src/main.tsx) | Mantine base CSS, Toastify CSS, global colors/animations/buttons/inputs, global overrides; theme/provider setup. |
| [colors.scss](../src/global/colors.scss) | Semantic CSS variables, dark/light definitions, legacy aliases. Main color authority for custom CSS. |
| [mantine_theme.ts](../src/theme/mantine_theme.ts) | Mantine palettes, primary color/shade, default radius, canonical body/heading font stacks. |
| [typography.scss](../src/global/typography.scss) | Local variable font faces, native typography inheritance, semantic headings, monospace content, and Toastify override. |
| [theme_context.tsx](../src/store/theme_context.tsx) | Scheme preference, stored under `app-color-scheme`; OS preference when unset. Mantine is forced to that resolved scheme. |
| [index.css](../src/index.css) | Global menu/combobox/popover/dropdown surfaces and option states. |
| [App.css](../src/App.css) | Reset, body background, thin scrollbars, and `html { overflow: hidden; }`. Imported by App after the base styles. |
| [buttons.scss](../src/global/buttons.scss), [inputs.scss](../src/global/inputs.scss) | Global `ui-*` class recipes. |
| [card.scss](../src/global/card.scss), [side-panel.scss](../src/global/side-panel.scss) | Reusable Sass mixins; not standalone React components. |
| [animations.scss](../src/global/animations.scss) | Shared motion tokens, mixins, keyframes, utilities. |

Mantine palettes are `emerald`, `stoneGray`, `skyCyan`, `goldOre`, and `redstone`. Primary is `emerald`, shade `5`. Use semantic CSS variables in custom styles and existing Mantine variants/`classNames` for controls. Match the original component's variant as well as its class: setting `--button-bg` does not guarantee that every Mantine variant paints that background.

## Color inventory

These are source token values, not colors sampled from screenshots. Translucent surfaces blend with the page background.

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| `--black` | `#000000` | `#000000` | Shadows/overlays |
| `--white` | `#ffffff` | `#ffffff` | Explicit white |
| `--bg-canvas` | `#050607` | `#f4f7fb` | Deep page background |
| `--bg-subtle` | `#090b0d` | `#eef3f8` | Body/background layer |
| `--bg-surface` | `#101215` | `#ffffff` | Rows, panels, cards, dialogs |
| `--bg-elevated` | `#171a1f` | `#f8fbff` | Controls, image wells, hover layers |
| `--bg-overlay` | `#1f2329` | `#e8eef6` | Raised/overlay details |
| `--text-primary` | `#e8ecef` | `#1c2632` | Titles and main content |
| `--text-secondary` | `#bcc4cb` | `#4d5f72` | Labels and secondary actions |
| `--text-muted` | `#8f98a2` | `#6e8093` | Hints, filenames, dates |
| `--text-disabled` | `#6b747f` | `#98a6b4` | Disabled content |
| `--accent-primary` | `#22c55e` | `#6f5ab8` | Selection, navigation, primary accent |
| `--accent-primary-hover` | `#16a34a` | `#624ea8` | Accent hover |
| `--accent-primary-active` | `#15803d` | `#564596` | Accent pressed state |
| `--accent-primary-soft` | `#0f1f17` | `#ede9f8` | Restrained accent backgrounds |
| `--accent-primary-contrast` | `#ecfdf5` | `#ffffff` | Text over accent treatments |
| `--accent-cyan` / `--accent-cyan-hover` | `#22d3ee` / `#06b6d4` | `#0ea5c6` / `#0a8da9` | Secondary decorative accent |
| `--accent-gold` / `--accent-gold-hover` | `#facc15` / `#eab308` | `#d9a909` / `#bd9100` | Secondary decorative accent |
| `--info` / `--info-hover` | `#38bdf8` / `#0ea5e9` | `#0284c7` / `#0369a1` | Information |
| `--success` / `--success-hover` | `#34d399` / `#10b981` | `#059669` / `#047857` | Success feedback |
| `--warning` / `--warning-hover` | `#f59e0b` / `#d97706` | `#b45309` / `#92400e` | Warning feedback |
| `--danger` / `--danger-hover` | `#ef4444` / `#dc2626` | `#dc2626` / `#b91c1c` | Destructive/error feedback |
| `--border-subtle` | `#1a1e24` | `#dde6f0` | Dividers/image wells |
| `--border-default` | `#252a32` | `#c8d4e2` | Ordinary controls and rows |
| `--border-strong` | `#353c47` | `#aebfd2` | Neutral hover and scrollbars |
| `--border-danger` | `#7f1d1d` | `#e8b4b4` | Destructive border |
| `--border-accent` | `#166534` | `#b4a4df` | Accent outline/tag border |
| `--border-focus` | `#22c55e` | `#6f5ab8` | Focused fields |

Legacy aliases map to semantic tokens: `--background` → `--bg-canvas`, `--background-emphasis` → `--bg-surface`, `--borders` → `--border-default`, `--highlight` → `--accent-primary`, `--highlight-hover` → `--accent-primary-hover`, `--secondary` → `--text-secondary`, `--text-grayed` → `--text-muted`. Prefer semantic names in new CSS.

### Recurring surface recipes

| Surface | Existing recipe |
| --- | --- |
| Asset/tag row; normal panel/card | `color-mix(in srgb, var(--bg-surface) 65%, transparent)` + 1px default border. |
| Image well | Elevated 90% + subtle border. |
| Shared card action | Outlined dark/transparent control, neutral text; mixins specify elevated 55% base/hover variables. Muted hover uses soft accent 36%; destructive hover changes border to danger. |
| Modal/popover | Surface 96%; default or subtle border; heavier black shadow. Tag/collection select dropdowns use 92%. |
| Navbar | Canvas 88%; subtle bottom border; `blur(10px) saturate(120%)`. |
| Tag badge | Soft accent 32%, accent border, primary text; selected form pills use solid soft accent and contrast text. |

The dark neutrals are intentional; the accepted identity is near-black layered surfaces. Avoid introducing a lighter flat gray panel or relying on unstyled Mantine defaults for a new overhaul surface. Green is an accent, not the default fill of every action.

## Typography, spacing, and shape

Typography is now shared across the project, including native text, Mantine
controls, portal dialogs/drawers, and notifications:

- Body, labels, fields, buttons, navigation, and asset names: **Inter Tight**.
- Semantic headings and Mantine Title: **Sora**, default weight 600; existing
  heading classes may use 700. Body/control weights remain 400/600 as appropriate.
- Code/preformatted content: existing Mantine monospace stack.

Both existing theme fonts are now locally hosted variable WOFF2 files in
`public/fonts/`, with their original licenses and source notes. Inter Tight covers
weights 100–900; Sora covers 100–800. They are preloaded with `font-display: swap`;
no runtime external font request is needed. The Mantine theme remains the single
source for font stacks, and `src/global/typography.scss` applies its variables to
native elements. Toastify needs a host-scoped override because it injects root
font defaults at runtime. The upload page no longer needs its temporary scoped
font-family workaround. Do not add page-specific font families or restore serif
fallbacks. Font sizes/weights still follow the existing semantic roles below.


These are recurring measurements, not a centralized spacing/type token system:

| Element | Existing measurements |
| --- | --- |
| Row name | `0.9rem`, weight 600, primary text; asset rows ellipsize; tag names may wrap. |
| Card name | Schematic `0.98rem`, collection `1.05rem`; weight 700, line-height 1.3, centered/ellipsized. |
| Page/section heading | Browse and Tags titles `1.18rem`/700; side-panel title `1rem`/700. |
| Field labels | Usually `0.76–0.85rem`, weight 600–700, secondary text; compact forms use uppercase and `0.02em` letter spacing. |
| Supporting text | Usually `0.85–0.92rem`; filenames `0.78rem`, dates `0.75rem`; multiline hints around line-height 1.4–1.5. |
| Gaps/padding | Common gaps 4/6/8/10/12/14/16px; desktop page padding 18–20px, mobile 10–16px. Follow the surrounding screen. |
| Shape | Mantine default radius `sm` (4px in audited render); shared rows/action buttons 6px; fields/image wells 4px; some picker rows/drawers 8px; circles/pills use 999px/`xl`. |
| Asset row | Padding `8px 10px`, gap 12px, `min-height: 68px`, 72×52px thumbnail. Tags use same recipe with 52px minimum height. |
| Asset card | Minimum width 230px, 180px image area. Collection grids use 14px gaps, tighter on mobile. |
| Controls/icons | Fields commonly 36px tall; row action buttons commonly compact `xs`, around 30–32px tall. Most action icons 16px, navigation 16–18px, inline help 14px. Preserve accessible names. |

## Shared CSS APIs

Modal/sidebar close controls use one borderless recipe: `ui-close-button`, 34px
target, 18px Tabler X, transparent base, neutral hover, and visible keyboard focus.
Mantine CloseButton defaults come from the theme; custom drawer/preview closes
use the same class. Do not add local close-button borders/background skins.
Sidebar collapse arrows and field-clear controls are different actions and keep
their own styling. New Collection uses the modal header X and a form without
sidebar collapse controls. Creation hints are omitted; drop/paste still work.

Schematic list rows place their 3D preview icon in the right-hand action group,
using the same button size/style as edit/download actions. Card view keeps its
image overlay. Row-level keyboard shortcuts ignore nested controls so keyboard
preview activation cannot also trigger Get.

Upload page visual first pass: file picker spans the top, metadata sits left,
3D preview and image picker sit right, with a fixed submit footer and scrolling
body. The page uses a 65% translucent surface matching the Library sidebar, shared typography, title-case labels,
and matching picker placeholders. Empty 3D preview is 180px; selected preview is
280px. Below 760px, content stacks while the submit footer remains reachable.
These overrides are scoped to their form surfaces.
The collection Upload New Schematic modal now matches the upload page's field
surfaces, placeholder colors, title-case labels, and radii through modal-scoped
rules. Its modal root has `create-schematic-modal` so nested shared-input selectors
apply. The drag/drop hint is removed while drag/drop and paste handlers remain.
Inline preview idle text uses `--text-muted`; loading/error treatment is retained.
Review capture: [upload modal](previews/upload-modal.png).
CollectionsPicker accepts an optional label with its previous label as default.
No upload validation, image-byte preservation, or renderer recovery changes.
Review captures: [desktop](previews/upload-workspace-desktop.png),
[mobile](previews/upload-workspace-mobile.png).

| Module | Reuse |
| --- | --- |
| `buttons.scss` | `.ui-button-template`, `.ui-button-template--surface`, `.ui-icon-button-template`, `.ui-icon-button-template--surface`. Border and shared hover transitions; icon surface has disabled opacity 0.45. |
| `inputs.scss` | `.ui-input-template`, `--transparent`, `--elevated`; primary text/default border and focus border. Some rules intentionally use `!important` to override Mantine. |
| `card.scss` | `card-base`, `card-image-wrap`, `card-image-skeleton`, `card-blurhash`, `card-image`, `card-image-placeholder`, `card-tag`. |
| `card.scss` action mixins | `card-button-base` + `card-button-get`, `card-button-muted`, `card-button-danger`, or `card-button-edit`. Match the existing component's Mantine variant/size too. |
| `side-panel.scss` | `side-panel-shell($surface-opacity: 65%, $border-color: var(--border-default), $with-shadow: true, $shadow-opacity: 12%)`; `side-panel-input($surface-opacity: 65%)`; `side-panel-input-bg`. |
| `side-panel.scss` layout | Width 280px, collapsed width 64px; `side-panel-resize($property)`, `side-panel-header`, `side-panel-title`, `side-panel-toggle`, `side-panel-content`. |

For new page styles, use scoped BEM-style classes (`block__element--modifier`), `@use` the existing modules, and attach Mantine `classNames` to the appropriate slot. Do not copy whole shared recipes into a parallel component library.

Example scoped Sass recipe, following the existing tag actions:

```scss
@use "../../global/card.scss" as card;
@use "../../global/side-panel.scss" as side-panel;

.example-panel {
  @include side-panel.side-panel-shell($with-shadow: false);

  &__input {
    @include side-panel.side-panel-input();
  }

  &__action {
    @include card.card-button-base();
    @include card.card-button-muted();
  }

  &__delete {
    @include card.card-button-base();
    @include card.card-button-danger();
  }
}
```

## Interaction states

- Ordinary controls stay dark with visible 1px borders. Neutral hover raises text/border contrast; accent hover/selection uses green outlines or a restrained soft tint.
- Destructive icon hover/focus changes its border to `--border-danger`. Schematic, collection, and tag rows/cards also use `:has(...)` to reflect that border on the containing item.
- Shared clickable cards lift 2px on hover, 1px when active; schematic rows override this to 1px/0px. Focus within receives an accent border/ring.
- Field focus uses `--border-focus`; dropdowns define hovered, active, checked, and selected states through Mantine data attributes.
- Use Tabler icons already installed: `IconEdit`, `IconTrash`, `IconPlus`, `IconSearch`, chevrons, layout grid/rows, download, cube preview. Icon-only actions need a specific `aria-label`; retain `title`/tooltip where the existing control uses one.
- Loading actions use Mantine `loading`, disable conflicting actions, and preserve drafts on failed saves. Shared confirmation accepts inline `error`; its caller must guard dismissal during a pending write when required. It does not enforce that guard itself.

## Layout, background, and scrolling

Authenticated pages share `/images/background/jungle-background.jpg`, covered and centered, with a 165-degree canvas/subtle gradient at 82%/80% and a black 54% layer. [AuthenticatedPageBackground](../src/components/authenticatedPageBackground/AuthenticatedPageBackground.tsx) wraps ordinary centered pages. Browse/Collections have their own workspace layouts. Collection Details uses additional **static** cyan/gold radial accents.

The shared background component adds blurred cyan/gold drifting glows. Reusing it also brings those animations and its centered layout; it is not a drop-in workspace shell without sizing overrides.

Navbar bar height is 66px plus its bottom border. Existing pages subtract 66, 68, or 80px from viewport height; this is an inconsistency, not three interchangeable layout tokens. When embedding pages, constrain them to available workspace height rather than stacking viewport-sized shells.

- Give flex/grid ancestors a bounded height and `min-height: 0`; use `min-width: 0` for shrinking content.
- Put `overflow-y: auto` on the intended content/list region. Keep headers, search, creation controls, and pagination controls fixed where the page already does so.
- Tags is the explicit list-only scrolling reference: fixed controls; flexing list; contained overscroll; stable scrollbar gutter; hidden horizontal overflow; `100dvh` support.
- Browse separates fixed header/filter panel from the scrolling result body. Side panels collapse from 280px to 64px; hiding interactive content uses `inert`/`aria-hidden` in callers, not just CSS opacity.
- Global scrollbars are thin, with a `--border-strong` thumb on a transparent track; WebKit width/height 8px and pill-shaped thumb.
- Profile intentionally scrolls its main content region; do not infer that every screen must have the same list container.

| Existing breakpoint | Pattern |
| --- | --- |
| 980px | Main browse/collection controls become compact; collection navigation uses its mobile drawer. Forms/details use modals at every width; filters stay inline. |
| 960px | Navbar desktop links/profile menu hide; burger/mobile menu modal appears. |
| 620–640px | Phone padding, title/toolbar wrapping, full-width content. |
| 720px | Membership modal search/action rows stack. |
| 860px | Profile columns stack. |
| 1024px | Upload/preview layouts adapt. |

Reuse the relevant screen's breakpoint and drawer behavior. These are existing local breakpoints, not a newly unified responsive system.

## Motion inventory

| Shared API/pattern | Current behavior |
| --- | --- |
| `interactive-hover-transition` | 170ms `ease`: background color, text, border, shadow; disabled under reduced motion. |
| `interactive-card-hover-transition` | 220ms `cubic-bezier(0.22, 1, 0.36, 1)`; lift/tint/border/shadow and focus treatment. Reduced motion removes transforms; color/border/shadow transitions remain. |
| `image-fade-reveal` | 400ms `ease` opacity to configurable loaded opacity; disabled under reduced motion. |
| `.page-fade-in` / `page-fade-in` | 320ms `ease-out`, opacity + 8px upward settling; disabled under reduced motion. |
| `.page-scroll-lock` | Scroll-lock utility, not an animation. |
| Side-panel resize | 320ms same cubic easing; content opacity 180ms with 100ms opening delay, 12px translation, delayed visibility on close. Reduced-motion overrides included. |
| Navbar | Text/profile/bell 160ms; active underline width 220ms and opacity 160ms. |
| Card images | Shared reveal plus schematic brightness/saturation hover adjustments; BlurHash fade 220ms. Schematic image opacity 0.94, brightness 0.86, saturation 0.9 before hover. |
| Preview affordance | Card cube scales 0.8 → 1, about 200ms; row cube uses opacity/scale about 150ms. |
| Copy-success indicator | Existing overlay fades in 180ms; badge enters 260ms; check enters/draws 220ms; exits 220ms. Keep its timing coordinated with component unmounting. |
| Background glows | `authenticated-page-background-glow-drift` and equivalent login/register/reset keyframes: 14s alternating drift/scale; left glow delayed 1.6s. |
| Renderer modal | Backdrop fade 200ms in/300ms out; dialog translate 20px and fade over 300ms; spinner 800ms. Inline renderer spinner also 800ms; older preview spinner 750ms. These are component-local keyframes. |
| Smaller local transitions | Image-picker chevron 200ms, studio-user chevron 170ms, input-info hover 180ms; use existing components rather than cloning these. |

Use the shared motion mixins for new repeated interactions. Keep changes small and functional; do not add continuous decorative motion to the library. Reduced-motion coverage is partial in existing local animations; see findings below.

## Reusable React components and flows

Paths are existing implementations, even where a reusable component currently lives under a page directory.

| Component | Source and intended reuse |
| --- | --- |
| `AppModal` | [Component](../src/components/appModal/AppModal.tsx), [styles](../src/components/appModal/app-modal.scss): shared centered form/detail shell, title, close control, field styles, and pending-write dismissal guard. See the [modal guide](styles/MODALS.md). |
| `ActionConfirmModal` | [Component](../src/components/actionConfirmModal/ActionConfirmModal.tsx): shared destructive confirmation for schematic/collection/tag/member actions. Props: opened/close/confirm, title, description, confirm/cancel labels, loading, optional error. Centered warning icon, dark 96% surface, outlined cancel/destructive buttons. |
| Library workspace | [Component](../src/pages/library/Library.tsx): folder navigation/breadcrumb shell around existing asset pages, themed creation/move dialogs, existing shared forms. For a confirmation launched from an editor modal, `ActionConfirmModal` accepts optional `zIndex`; Collection Details uses 300 above the editor's 200. Other callers retain their default stacking. |
| Collection search in library | [Component](../src/pages/library/LibraryFolderSearch.tsx): fixed search field above the scrolling folder/results navigation, using shared input/button styles. Existing collection name/tag search and pagination are preserved; matching rows include ancestor paths. |
| `AuthenticatedPageBackground` | [Component](../src/components/authenticatedPageBackground/AuthenticatedPageBackground.tsx): shared image/overlay/glows and content wrapper for Tags, Upload, Profile. |
| `Navbar` | [Component](../src/components/navbar/Navbar.tsx): shared navigation, profile menu, notifications, mobile menu modal. Preserve navigation behavior when changing destinations. |
| `Loading` | [Component](../src/components/loading/Loading.tsx): centered Mantine oval loader; `role="status"`, polite live region, accessible label. Requires an appropriately sized parent. |
| `InputInfoIcon` | [Component](../src/components/input_info_icon/InputInfoIcon.tsx): accessible help trigger + portal HoverCard; open/close delays 120/140ms. |
| `SchematicCard` / `SchematicRow` | [Card](../src/pages/browse_schematics/components/SchematicCard.tsx), [row](../src/pages/browse_schematics/components/SchematicRow.tsx): permission-aware retrieval/edit/download/remove actions, preview callback, shared confirmation, collection-context removal. Reuse without changing Phase 3 card design prematurely. |
| `CollectionCard` / `CollectionRow` | [Card](../src/pages/collections/components/card/CollectionCard.tsx), [row](../src/pages/collections/components/list/CollectionRow.tsx): collection navigation, edit/remove flow, shared card/action styles. |
| `SchematicImage` | [Component](../src/components/schematicImage/SchematicImage.tsx): image URL refresh/error recovery, asynchronous decoding. Use with existing BlurHash/skeleton handling rather than a bare remote image where refresh matters. |
| `SchematicCopySuccessIndicator` | [Component](../src/pages/browse_schematics/components/SchematicCopySuccessIndicator.tsx): existing animated retrieval feedback; not a generic success modal. |
| `BrowseFilters` | [Component](../src/pages/browse_schematics/components/BrowseFilters.tsx): inline header filters on desktop/mobile: search, controlled tags/collections, and an always-visible clear X, disabled when no filters are set. Tag management link is hidden in filters. |
| `TagsInput` | [Component](../src/pages/upload_schematics/components/tagsInput/TagsInput.tsx): controlled ID-based vocabulary selector, retry/errors, selected-pill states, owner management link. Do not substitute free-text entry. |
| `CollectionsPicker` | [Component](../src/pages/upload_schematics/components/collectionsPicker/CollectionsPicker.tsx): existing controlled multi-collection selection; styled consistently with TagsInput. |
| `FileInput` / `ImgInput` | [File](../src/pages/upload_schematics/components/fileInput/FileInput.tsx), [image](../src/pages/upload_schematics/components/imgInput/ImgInput.tsx): existing field labels, file icons, image preview/collapse UI. |
| `CreateSchematicModal` | [Component](../src/pages/collections/components/collection_details/CreateSchematicModal.tsx): reusable upload modal, optional preselected collection, existing upload/error flow. |
| `EditSchematic` | [Component](../src/pages/browse_schematics/components/EditSchematic.tsx): schematic editor in `AppModal`, preserving field/action and save behavior. |
| `AddCollection` | [Component](../src/pages/collections/components/add_collection/AddCollection.tsx): creation form hosted by `AddCollectionModal`; accepts success/submission callbacks and the target `parentId`. The launcher supplies the parent location. |
| `ManageSchematicsModal` | [Component](../src/pages/collections/components/collection_details/ManageSchematicsModal.tsx): membership picker, search/pages, pending changes, save/retry behavior. Reuse its delta workflow. |
| Renderer components | [Modal](../src/components/schematicRendererModal/SchematicRendererModal.tsx), [inline](../src/components/schematicRendererInline/SchematicRendererInline.tsx): existing binary preview/lifecycle flows. [SchematicPreview](../src/components/schematicPreview/SchematicPreview.tsx) is a separate implementation; do not assume identical behavior. |
| Notifications | [Bell](../src/components/notifications/NotificationsBell.tsx), [dropdown](../src/components/notifications/NotificationsDropdown.tsx): existing navigation widgets; current notification data is sample data. |
| Feedback helpers | [popupMessage](../src/lib/popupMessage.ts), [schematicWriteResponse](../src/lib/schematicWriteResponse.ts): existing success/warning/error handling. Preserve warnings for writes that succeeded but could not fully refresh/link. |

Build on Mantine `Button`, `ActionIcon`, `TextInput`, `MultiSelect`, `Modal`, `Drawer`, `Menu`, `Alert`, `Tooltip`, `Group`, `Stack`, `Card`, `Pagination`, and `Loader`. An unstyled instance may not match the application; attach the existing recipes and class slots.

## Review findings: do not silently turn these into standards

1. **Theme mismatch:** dark CSS primary is green, light CSS primary is violet, but Mantine primary remains emerald for both. The dark token comment still says “deep violet.” Record actual values; theme alignment needs a separate deliberate change.
2. **Typography mismatch — resolved 2026-12-03:** the theme named Inter Tight/Sora but did not load them, and the reset let native text inherit Times New Roman. Local font faces, a shared native typography baseline, heading roles, and a Toastify host override now resolve that mismatch. Browser checks cover loaded faces and rendered native/Mantine text in Library, portal drawers, Tags, Upload, Profile, auth/reset, and error pages.
3. **Viewport offsets differ:** 66/68/80px subtractions coexist. Do not copy them into nested workspace panels; measure the available height.
4. **Hardcoded preview styles:** renderer surfaces such as `#1a1b1e`, `#25262b`, white text, and black overlays bypass semantic tokens. Preserve renderer behavior during this phase; do not use those colors for the library shell.
5. **Reduced motion is incomplete:** shared helpers mostly handle it, but navbar/glows/renderer/preview affordances and some local effects lack full overrides. The copy-success rule does not explicitly disable every descendant animation. Do not claim blanket compliance; new motion should include reduced-motion behavior.
6. **Toast settings differ:** App's container defaults to bottom-right/hidden progress, while `popupMessage` requests top-right/visible progress. Reuse the helper for current flows; do not document one position as universal.
7. **Styles are only partly centralized:** row shells, labels, modal/drawer shells, and some page backgrounds repeat locally. Reuse existing helpers where available; extraction should be a deliberate scoped change, not an automatic overhaul prerequisite.
8. **Focus/disabled states vary:** some older controls suppress outlines or rely on hover. Preserve meaningful visible focus and touch access in new UI; do not copy a missing focus state as a requirement.

## Audit evidence and use during overhaul

Source review covered the theme/global modules, active browse/collection/tag/upload/profile styles, auth backgrounds, shared components, selectors, dialogs, navbar, and renderer/copy animations. Legacy profile styles are excluded as an overhaul reference.

A local read-only browser audit used mocked API data at 1280×800 and 390×844. Browse and tag rows matched: surface 65%, default 1px border, 6px radius, `8px 10px` padding, 12px gap. Tags scrolled 250px while controls stayed fixed, with no desktop horizontal overflow. Collection page entrance animation computed to `none` under reduced motion. No page errors occurred. This was a representative audit, not an exhaustive light-mode/accessibility review or Phase 2 verification.

Before an overhaul UI change, identify the matching component and recipe here. After the change, compare against Browse Schematics in desktop/mobile layouts and check default/hover/focus/loading/error states plus intended scrolling. Extend this file when an accepted reusable pattern changes; keep isolated inconsistencies separate from the shared design.


Experimental platform navigation follows the original Library controls: parent
sections/projects toggle with animated children and rotating chevrons; asset leaves
navigate. Hover outlines stay neutral rather than painting a full accent surface.
Collapsed icons fit the shared rail and open hover/click menus with nested project
choices. Project creation/edit/deletion use sidebar context menus (keyboard/touch
alternatives included), AppModal field classes and ActionConfirmModal for deletion.
No project landing/Overview or global project filter is shown. Breadcrumb text uses
the existing emerald palette. Project upload destinations reuse field/combobox recipes
and sit below the 3D preview. A temporary header reference toggle restores the original
schematic workspace without changing asset organization. Row favorite controls share
neutral outlined action surfaces and the card view’s filled yellow favorite star.

Experimental project rows omit ellipsis controls and fill the available width.
Right-clicking blank sidebar space or ordinary navigation rows opens New Project;
project context menus retain Edit/Delete. Project editors use Upload’s fade-down
entrance and honor reduced-motion preferences.

Projects use the existing 14px outlined pin icon/accent and context Pin to top /
Unpin actions. Pin changes are optimistic with silent success and error recovery.
A shared-style search input precedes the Projects branch in its own divided
section. The collapsed flyout puts New Project above search/results. Library’s
navbar underline includes project asset routes and remembered project locations.

Nested project flyouts order Edit and Delete first, then pin/recovery controls,
then the shared horizontal menu divider and asset-type links. The outer Projects
flyout keeps New Project first and its divider before search/project rows.

Sidebar context menus include Collapse all for every actor. It closes global and
project branches without changing the current asset page, using a saved closed
default so later-loaded projects also stay folded. The closed experimental rail
centers its expand chevron over the icon column with its bounds inside the panel.


Models & Entities visual alignment (2026-12-14): cards and rows reuse Library
schematic surfaces and icon action recipes. Card image/placeholder and name remain;
actions sit at the image's bottom-left. File workspaces use a flat list and a
keyboard/pointer resizable split, stacking on narrow containers. Repeated file
count banners are omitted. Search uses the schematic 350 ms delay; its view toggles
reuse the schematic 36px controls in the search row. See
[entity files](styles/ENTITY_FILES.md) for implementation references. Standard
Mantine dialogs now share [AnimatedModal](../src/components/animatedModal/AnimatedModal.tsx)
for first-mount entry and reduced-motion behavior; confirmation styling is unchanged.
