# Modal style guide

Source-reviewed: 2026-12-07. Part of the [website style reference](../STYLE_REFERENCE.md).
This collects existing modal recipes for reuse; it does not introduce a new theme
or imply that every current dialog already follows every recommendation.

## Choose an existing pattern

| Use | Reference |
| --- | --- |
| Shared form/detail shell | [AppModal](../../src/components/appModal/AppModal.tsx): default width for small forms; collection editors use `lg`, schematic editing uses `xl`. |
| Form or upload | [CreateSchematicModal](../../src/pages/collections/components/collection_details/CreateSchematicModal.tsx) and its [styles](../../src/pages/collections/components/collection_details/create-schematic-modal.scss). Centered Mantine `Modal`, `radius="sm"`; upload uses `size="xl"`. |
| Membership picker | [ManageSchematicsModal](../../src/pages/collections/components/collection_details/ManageSchematicsModal.tsx) and its [styles](../../src/pages/collections/components/collection_details/manage-schematics-modal.scss). Same shell/header as Upload, with search, results, pending changes, and save actions. |
| Add/move schematic destinations | [SchematicSelectionToolbar](../../src/pages/browse_schematics/components/SchematicSelectionToolbar.tsx). Reuses Upload's shell/header/field classes and shared collection picker; uses the default modal size. |
| Destructive confirmation | [ActionConfirmModal](../../src/components/actionConfirmModal/ActionConfirmModal.tsx) and its [styles](../../src/components/actionConfirmModal/action-confirm-modal.scss). Reuse this component for delete/remove confirmations. |

Use [AppModal](../../src/components/appModal/AppModal.tsx) for ordinary new
form/detail dialogs. Its [shared styles](../../src/components/appModal/app-modal.scss)
implement Upload/Manage's shell and header, consistent fields, and the existing
close-button recipe. It provides an accessible title, centered layout, and a
`busy` prop that blocks X, Escape, and backdrop dismissal during writes. Callers
must also disable or guard any in-body Cancel action.

All standard dialogs use [AnimatedModal](../../src/components/animatedModal/AnimatedModal.tsx),
including AppModal, confirmations, upload/manage, tags and selection dialogs. It
starts with one closed frame before forwarding `opened` to Mantine, so mounting
an already-open dialog runs its fade-down entry (200 ms). Existing open/close,
focus and busy-dismissal guards remain intact. Reduced-motion preference forces
zero duration. Optional caller transition settings are preserved otherwise.

Use this wrapper rather than importing Mantine Modal directly for a new standard
dialog. Callers no longer need their own first-frame workaround; existing Project
editor staging remains compatible.

Collection Details, collection editing, New Collection, Move Collection, schematic
editing and the mobile navbar menu use this shell. Collection navigation
keeps its desktop sidebar and mobile navigation drawer. Upload/Manage and the
specialized confirmation/renderer components retain their existing implementations;
there is no app-wide `Modal` theme override.

## Shell, colors, and header

Use semantic tokens from [colors.scss](../../src/global/colors.scss). Full
dark/light values live in the main guide's [color inventory](../STYLE_REFERENCE.md#color-inventory).
The shared shell follows Upload and Manage's existing measurements:

| Part | Recipe |
| --- | --- |
| Content surface | `color-mix(in srgb, var(--bg-surface) 96%, transparent)` |
| Content border | `1px solid var(--border-default)`; confirmation uses `--border-subtle`. |
| Shadow | `0 20px 44px color-mix(in srgb, var(--black) 42%, transparent)` |
| Corners | Mantine `radius="sm"`; keep the existing theme value. |
| Header | Vertical `180deg` gradient from `--bg-elevated` at 92% to `--bg-surface` at 88%, both mixed with transparent. |
| Header spacing | `padding: 18px 18px 14px`, `gap: 14px`, centered alignment, `1px solid var(--border-subtle)` bottom divider. |
| Title | `--text-primary`; Upload/Manage use `Title order={3}`. Inherit Sora from the theme. |
| Supporting copy | `--text-secondary`; hints/placeholders use `--text-muted`. Body and controls inherit Inter Tight. |
| Body spacing | `AppModal` uses `padding: 0.95rem 18px 18px`; Upload top padding is `0.95rem`, Manage `0.8rem`. |

Avoid new hardcoded dark colors or green-filled modal panels. Keep the title slot
flexible with `min-width: 0` where content shares a row with close/actions.

## Buttons and close controls

Shared recipes live in [buttons.scss](../../src/global/buttons.scss);
[mantine_theme.ts](../../src/theme/mantine_theme.ts) assigns Mantine button intents.

| Action | Reuse and appearance |
| --- | --- |
| Primary save/upload/add/move | `ui-button-template ui-button-template--accent`. Neutral `--bg-elevated` surface at 55%, `--accent-primary` content, `--border-accent` outline. Hover: surface 65%, border `--accent-primary`. |
| Secondary/cancel | `ui-button-template ui-button-template--surface` with the existing secondary Mantine variant, such as `variant="subtle"` in destination dialogs. Neutral surface 55%, `--text-secondary`, `--border-default`. Hover: surface 65%, `--text-primary`, `--border-strong`. |
| Destructive confirm | Keep `ActionConfirmModal`'s outlined danger recipe: transparent base, `--white` content, `--border-danger`; hover mixes `--danger` at 24%. Do not apply the primary accent class. |
| Header close | Theme-provided Mantine CloseButton / `ui-close-button`: 34px target, 18px Tabler X, 6px corners, transparent and borderless. Hover: elevated 65% with primary text. Focus: 2px secondary-text outline, 2px offset. Disabled opacity 0.45. |

Default/filled Mantine buttons receive `app-button--accent`; secondary variants
receive `app-button--secondary` unless a custom color intent applies. Match both
the existing variant and class recipe. Primary/secondary action corners are 6px.
Accent colors follow semantic tokens: dark mode is green; light mode currently
has a [known CSS/Mantine accent mismatch](../STYLE_REFERENCE.md#review-findings-do-not-silently-turn-these-into-standards).

Use clear action labels such as Save Changes, Upload, Move, Delete, and Cancel.
Destination dialogs place Cancel before the primary action in a growing button
group; Upload uses a full-width submit. Keep the matching flow's layout.
Confirmation has no header X: its centered warning icon, title, description,
inline error, and paired Cancel/destructive actions form a separate pattern.

## Fields, layout, and states

- Use `app-modal__field-label` and `app-modal__field-input` for fields inside
  `AppModal`; its body also styles the existing shared file/image/tag/collection
  inputs. Reuse existing `TextInput`, `TagsInput`, `CollectionsPicker`, `FileInput`, and
  `ImgInput`. Upload's modal root is `create-schematic-modal` so scoped shared-field
  selectors apply. Match its field classes instead of relying on bare defaults.
- Upload labels use `--text-secondary`, `0.8rem`, weight 600, title case, and an
  8px bottom margin. Its fields use primary text, muted placeholders, and 6px
  corners. Reuse [shared input recipes](../../src/global/inputs.scss) and
  [side-panel input mixins](../../src/global/side-panel.scss) for matching controls;
  focus uses `--border-focus`.
- Size to content: large upload/membership flows use `xl`; small destination
  dialogs keep the default width. Upload's two-column body stacks at 1024px;
  membership search/action rows stack at 720px. Keep long content scrollable and
  actions reachable without horizontal overflow on phones.
- Use Mantine `loading` on submit, disable conflicting controls, preserve drafts
  on failure, and show inline errors. Guard `onClose` during writes when dismissal
  must be blocked; account for X, Cancel, Escape, and backdrop clicks.
  `ActionConfirmModal` disables Cancel while loading but delegates dismissal
  guarding to its caller.
- Preserve keyboard focus visibility, accessible dialog naming, focus trapping,
  focus restoration, and accessible names for icon-only controls. Verify custom
  title/content arrangements; do not assume a styled text element labels a dialog.
- Check desktop/mobile layouts and default, hover, keyboard focus, disabled,
  loading, and error states when changing UI. Include reduced-motion behavior
  when adding motion.

## Existing exceptions

[SchematicRendererModal](../../src/components/schematicRendererModal/SchematicRendererModal.tsx)
uses a custom fullscreen overlay with hardcoded renderer colors and local
animations. It shares the close-button recipe, but its shell is not the reference
for new form dialogs. Existing modal shells and body spacing are only partly
centralized; this guide documents their common styling without claiming a shared
implementation or a complete accessibility audit.

## Verification

With a local frontend running, use
`SELECTION_PREVIEW_URL=http://127.0.0.1:5178 npm run test:modals:browser`.
The suite uses mocked API data and checks desktop/mobile placement, short-screen
overflow, accessible names, focus containment/restoration, shared header/label
styles, pending-save dismissal guards, and retained collection navigation.
