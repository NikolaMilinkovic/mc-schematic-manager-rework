# Schematic card actions and selection

Card view in the library and collection details uses a right-click context menu with Select first, followed by permitted Edit, Download, Remove from collection, and Delete actions. The menu has no title or Copy action; its top-left corner opens at the cursor. Action visibility follows permissions; collection removal requires collection edit permission. Row view retains its action buttons and adds a selection checkbox at the far right. Selected rows have a green border and a subtle green background.

Normal card clicks copy the schematic command. Right-click → Select starts selection mode. Click anywhere on a card to select/unselect it, except the 3D preview button. Selected cards retain the existing dark copy-success overlay and centered checkmark, plus a green border. No corner checkboxes are shown.

Keyboard users can focus the card's primary control and open the menu with Shift+F10 or the Context Menu key. Enter/Space toggles selection in selection mode. The 3D preview is a separate sibling button. Holding the primary mouse/touch press on a card or row for 0.8 seconds selects it without copying or toggling it again on release; movement, scrolling, cancellation, and multiple pointers cancel the gesture.

## Selection and bulk actions

The toolbar appears only with selected schematics, shows `Selected: N`, and uses one horizontal row with a translucent surface. On narrow screens its controls scroll horizontally. Delete uses the same button style as the other controls.

- Selection survives paging, up to 500 schematics. Select page includes the complete current server page, including cards still being progressively rendered. If the page does not fit, nothing is added.
- Search/filter, folder, account/studio, and layout changes clear selection. Clear selection or unselecting the final item automatically exits selection mode and hides the toolbar. The next normal card/row click copies again when permitted; there is no Done button. A successful schematic edit also clears selection because the item's filter/membership eligibility may have changed.
- Delete permanently removes the complete selected batch and all owned library/collection references in one transaction. Remove from collection only removes current collection links.
- Move removes current source links and adds destination links atomically, preserving other memberships. In All schematics, Add to collection leaves every existing membership in place. Destination labels include folder paths.
- Bulk download produces one ZIP of original files. Defaults: 50 files, 64 MiB total original bytes, 65 MiB archive bytes. Selection is kept after download; over-limit requests require selecting fewer files.
- Confirmation dialogs freeze IDs and counts, including off-page selections. Cancel preserves selection. Search changes invalidate open confirmations before submission.
- Rejected batches apply no changes. Unavailable IDs are discarded with an explanation; valid selections remain. Unknown mutation results block retries of those IDs across navigation: reload and review before making a fresh selection. A committed write with a failed refresh is reported as saved.

## Implementation and rollout

Both repositories are required. The backend coordinates mounted schematic membership writers and hierarchy writers through the owner's existing `collection_tree_revision` transaction guard. Single-item deletion uses the same permission-checked service as bulk deletion. Image cleanup occurs only after a confirmed DB commit; failures produce warnings and logs.

Deploy the coordinated backend to every API process before enabling the frontend bulk controls. Drain older processes and in-flight unguarded writers; mixing them with the new bulk handlers does not provide the concurrency guarantee. No schema migration is required. No deployment or production data mutation was performed during implementation.

See the [implementation plan](plans/schematic-card-selection.md), [adversarial review](plans/schematic-card-selection-adversarial-review.md), and backend `docs/schematic-bulk-actions.md` for contracts, archive limits, and rollout details.

## Verification commands

Frontend:

```sh
npm run build
npm run lint
npm run test:selection
npm run test:library
npm run test:membership
npm run test:summaries
npm run test:tags
npm run test:preview
SELECTION_PREVIEW_URL=http://127.0.0.1:5194 npm run test:selection:browser
```

The selection browser suite requires a local Vite dev server with `VITE_BACKEND_URL=http://127.0.0.1:4179`; it mocks API calls and mutates only fixtures. It uses the sibling server repository's Puppeteer and writes screenshots under `/tmp`. Its memory probe imports the actual transport module through Vite and samples Chromium process RSS for a 64 MiB fixture. Full-project lint has 24 pre-existing errors and 2 warnings; baseline comparison found no new findings, and focused lint of new/rewritten selection code passes.
