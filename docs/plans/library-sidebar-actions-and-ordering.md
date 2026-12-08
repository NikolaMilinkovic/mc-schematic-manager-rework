# Library sidebar actions and collection ordering plan

Updated: 2026-12-04. Status: implemented and verified locally; essential [review fixes](library-sidebar-actions-and-ordering-adversarial-review.md) incorporated. Not deployed.

Make the Library folder sidebar support direct schematic transfers, collection actions, persistent collection ordering, and Expand all / Collapse all. Collections sort alphabetically by default at every level. Explicit reordering saves a manual order for that sibling group; Sort alphabetically restores automatic alphabetical sorting. A schematic can belong to several collections: moving it changes only its source and destination memberships. Moving a collection changes its position or parent and carries its existing subtree.

## Proposed behavior

Reversible collection organization and schematic moves use optimistic UI:
apply the move immediately, save in the background, and show no success toast.
Rejected or uncertain writes restore the prior visible state and show an error.
Unknown outcomes stay blocked pending reload/review. Reads cannot overwrite a
pending move; confirmed saves reconcile server counts and pagination. Moving
schematics preserves all memberships except the explicit source/destination.
Library-only filters that cannot prove an item no longer matches retain it until
the server refresh; unfiltered Library always retains moved schematics.

| Interaction | Result |
| --- | --- |
| Click a schematic without dragging | Keep its existing click behavior. |
| Drag an unselected schematic | Transfer that schematic immediately; no selection step. |
| Drag a selected schematic | Transfer the complete selected set, including selections on other pages. |
| Hold a schematic for 400ms without moving | Select it; release does not copy or toggle again. |
| Drop schematics from collection A onto B | Remove membership in A and add membership in B atomically; preserve all other memberships. |
| Drop schematics from Library onto B | Add membership in B; preserve every existing membership, including collections used as filters. |
| Alt/Option-drop schematics onto B | Add membership in B without removing the source membership; show Add in the drag feedback. |
| Click a collection | Navigate and show its children. Click the active row again to hide/show children. |
| Right-click a collection | Open its action menu without navigating. |
| Right-click unused sidebar space or Library | Offer root creation, root sorting, and tree expansion actions. |
| Drag collection above or below another | Insert before or after that collection, under its parent. |
| Drag collection onto another's center | Move inside it; insert alphabetically or append according to that group's sorting mode. |
| Drag collection onto Library | Move to root; use the root sorting mode. |
| Sort this level alphabetically | Restore automatic A–Z order for that sibling group, including future additions and renames. |
| Expand all / Collapse all | Open or close every expandable collection branch without changing the current page. |

Alphabetical sorting is the default for root collections and every collection's children. Saved sorting modes and manual order are shared by the studio in the DB; reordering or resetting order requires `collection.edit_collection`. Sidebar folders and child-folder tiles use the same order. Expansion is local UI state and requires no edit permission. Undo is outside this implementation's scope.

### Alphabetical and manual ordering

- Creating or renaming a collection in an alphabetical group places it at its alphabetical position. Moving a collection into that group through a center drop or Move to… does the same.
- An actual before/after drag or Move up/down switches only the destination sibling group to manual order. Capture the current alphabetical order before applying the change; unrelated levels remain alphabetical.
- New collections and center-drop/Move to… arrivals append in manual groups. Renaming an item in a manual group preserves its position.
- Sort this level alphabetically resets only the clicked collection's siblings. Root/blank-space sorting resets root collections. Child groups keep their own modes; sorting is not recursive.
- Use a small A–Z/Manual indicator for the currently browsed level. Explain the switch to manual order in drag feedback; do not add a confirmation to routine reorder operations.
- Alphabetical comparison is case-insensitive, uses natural numeric order, and has an ID tie-breaker. Use the same fixed collation in frontend and backend so names such as Tree 2 and Tree 10 order consistently across clients.

## Current implementation

- [Library.tsx](../../src/pages/library/Library.tsx) owns navigation, nested creation, and the Move collection dialog. `LibrarySidebar` owns menus and folder drag; `LibraryActionPanel` targets forms independently of the open route.
- [libraryTree.ts](../../src/pages/library/libraryTree.ts) indexes sibling groups and applies alphabetical/manual ordering. Optional modes/ranks retain compatibility with existing records.
- `SchematicDragProvider`, `SchematicCollectionLink`, and `useSchematicSelection` support direct single-item and selected-batch transfers, Alt/Option-add, and persistent recovery.
- [useHoldSelection.ts](../../src/pages/browse_schematics/components/useHoldSelection.ts) uses 400ms; browser assertions and usage docs match it.
- Existing bulk membership endpoints handle single schematics as one-ID batches and retain atomic source/destination semantics.
- `collectionOrdering.js` extends the shared owner transaction guard for placement/reset, creation, deletion, compatibility moves, and metadata renames. The tree reports `ordering_version: 1` and a layout revision.
- `CollectionEditor` is reused by collection details and sidebar actions. Manage/Upload completion refreshes the current workspace without installing the sidebar target into route-bound detail state.

## Direct schematic drag

At `dragstart`, freeze the source collection, IDs, account/studio, route scope, and selection generation. Dragging a selected item uses the selected set. Dragging an unselected item uses only that item, even when other schematics are selected; it does not clear or extend that selection. Show the exact count in the drag badge.

The temporary single-item operation must not require inserting the item into selection state. Separate the action snapshot from the selected-items map, then route both forms through the existing mutation/result handling. A successful operation removes only its successful IDs from selection; unrelated selections remain. Cancellation or rejection preserves selection. Unknown outcomes retain a persistent reload/review notice even with zero selected items.

Cancel hold selection when dragging starts, and suppress the release click so a drag cannot also copy or toggle. Keep the 400ms stationary hold, movement/scroll cancellation, and separate 3D/action controls. Cancel pending copy feedback when a drag starts. Apply these rules to cards and rows.

Show `Move N` or `Add N` and highlight valid destination folders. Same-source drops are no-ops. Library is not a schematic destination because it contains the complete library; removing collection membership remains an explicit action. Validate source membership and destination availability on the server at commit time. Do not navigate to the destination after dropping.

### Add without moving

Include an explicit Add to collection action in the schematic context menu and selection toolbar, including when viewing a collection. The context menu targets the clicked schematic; the toolbar targets the selected set. Reuse the existing destination picker and membership-add endpoint. This provides the same operation for keyboard and touch users.

Support Alt/Option-drag as a shortcut: holding the modifier at drop time selects Add rather than Move. Keep the native drag image action-neutral; update a live DOM label and drop effect while the modifier changes, then freeze the final action before submitting. Collection-source drags must allow both native copy and move effects. The modifier changes only schematic membership behavior, not collection dragging. Adding an existing membership and dropping on the source are no-ops.

## Sidebar context menus

Use the existing Mantine menu appearance and shared buttons/icons. Right-click opens the menu near the pointer, clamped within the viewport. Normal navigation, Ctrl/Cmd-click, and middle-click remain available. Do not open a custom menu over the search input or unrelated controls; preserve native text-edit menus there.

| Menu target | Actions |
| --- | --- |
| Blank sidebar space or Library | New collection at root; Sort root collections alphabetically; Expand all; Collapse all; Reveal current collection. |
| Collection | Open in new tab; Copy link; Edit collection; Upload schematic; Manage schematics; New subcollection; Move to…; Move up; Move down; Sort this level alphabetically; Delete collection. |

Group navigation, content actions, organization, and deletion with separators. Use specific labels: “Manage schematics” controls membership, while “Edit collection” edits name, tags, and cover image. A separate Rename item is unnecessary initially; Edit can focus the name field.

Add a sibling ellipsis button on hover/focus and keep it visible for touch/coarse pointers. Support Shift+F10/Context Menu key, normal menu arrow navigation, Enter, Escape, outside dismissal, and focus restoration. The ellipsis must not be nested inside the folder link. Mark the menu target subtly without changing the active collection or schematic selection. Apply the same menu to search results and the mobile sidebar drawer.

### Targeting and permissions

Freeze the clicked collection ID when opening an action. Right-clicking B while viewing A must upload into B, manage B, edit B, or create a child of B. It must not replace A's active collection store or silently navigate away. Switching targets must not overwrite an open form's draft.

Reuse `CreateSchematicModal` with `preselectedCollection` and `ManageSchematicsModal` with its explicit `collectionId`. Mount upload sessions per target so changing props cannot retain the previous collection's selection. Extract the existing collection editor into a reusable drawer with local target data rather than loading B into A's route-bound `activeCollection`. Reuse `AddCollection` and the existing confirmation/modal styles.

Use one refresh owner per completed sidebar mutation. Refresh the current schematic query, including Library collection filters, as well as affected collection/tree data; preserve unrelated selection and drafts. Reused modal saves must not trigger a second refresh cycle.

| Action | Existing permission |
| --- | --- |
| New collection or subcollection | `collection.add_collection` |
| Edit, Manage, Move, Reorder, reset alphabetical sorting, schematic membership drag/add | `collection.edit_collection` |
| Upload | `schematic.edit_schematic`, matching the existing Upload control; preserve existing server assignment checks. |
| Delete collection | `collection.remove_collection` |
| Open in new tab, Copy link, Expand all, Collapse all, Reveal current collection | Normal collection read access. |

Hide actions the account cannot perform. Disable temporarily unavailable actions with a reason, such as Move up on the first sibling or Delete on a collection with children. Revalidate permissions/ownership on the server; menu visibility is only UI behavior.

### Deletion

Keep the current leaf-only delete rule. A collection with children cannot be deleted; explain that its children must first be moved or removed. Confirm the exact collection name and explain that schematic files and their other memberships remain. Do not introduce recursive deletion.

Deleting the open collection navigates to its surviving parent. Deleting another collection preserves the current route. After success, refresh affected tree/count views and restore focus to a surviving neighboring folder or Library. Server validation remains authoritative if children or ownership change after opening the menu.

## Expand all and Collapse all

Add labeled Expand all and Collapse all icon buttons in the expanded sidebar header, with the same actions in the Library/blank-space menu. Include them in the mobile drawer. Operate on the complete loaded tree, not only visible rows; the tree API already returns all available collections.

Expand all opens every node that has children and clears conflicting collapsed overrides. Collapse all closes every branch, including the active collection's ancestors, and clears expanded overrides. It does not collapse the sidebar rail, navigate, or clear schematic selection. A subsequent explicit navigation reveals the destination's ancestor path again. Reveal current collection expands its ancestors and scrolls its row into view without navigating.

Keep expansion state shared between the desktop rail and mobile drawer for the current account/studio session. Tree refreshes preserve the user's choices for surviving IDs; account/studio changes reset them. Do not persist these controls as shared studio settings. Disable bulk expansion controls while dragging, and cancel hover-expansion timers when an action changes expansion state. Disable Expand all when all branches are open and Collapse all when all are closed.

Search remains active when these controls are used: update the underlying tree expansion state, then display it when search is cleared. Explain that effect in search-mode tooltips. Reveal current collection clears collection search so the revealed row is visible. Choosing a collection search result also clears search and reveals its children. Collection rows toggle their own children.

## Collection drag and drop

Use a typed drag session: either schematic IDs or one collection ID. Share lifecycle and hover infrastructure, but use separate payload types and drop rules so a schematic transfer cannot be interpreted as a folder move. Ignore external file/text drops in organization handlers.

Start collection dragging from its row after movement, excluding its ellipsis. Clicking an inactive collection loads it and shows its children; clicking the active collection toggles children without reloading. The chevron is part of the link, not a separate button. Use native desktop drag/drop already present in the project; provide equivalent Move to… and Move up/down actions for keyboard and touch. A pointer-based touch drag system can be added later if mobile dragging becomes a requirement.

### Drop zones and feedback

| Pointer zone on a collection row | Placement | Feedback |
| --- | --- | --- |
| Top 25% | Before target, under target's parent | Horizontal insertion line. |
| Middle 50% | Inside target, using its alphabetical/manual mode | Folder outline and “Move into…” label. |
| Bottom 25% | After target, under target's parent | Horizontal insertion line. |
| Library row | Move to root, using its alphabetical/manual mode | Root highlight and “Move to Library” label. |

Recompute the visible placement as the pointer moves. Indent insertion lines to the destination sibling level; an after indicator belongs after the target's entire visible subtree. Show the dragged collection name, and indicate that its subtree moves with it. Use local optimistic feedback; successful organization actions stay silent and failures show one error popup.

Expand a collapsed destination after approximately 600ms of center hover. Cancel the timer on leaving, entering an insertion zone, or ending the gesture. Allow edge scrolling inside the folder list. Scrolling must not navigate or submit a move. Keep the active route stable; if the currently viewed collection or an ancestor moves, update its breadcrumb path after refresh.

Reject own-row drops, descendant destinations, unavailable/foreign targets, depth overflow, and placements that leave the order unchanged. Moving before/after a descendant is also invalid if the resulting parent would create a cycle. One structural save may run at a time. Escape or dropping outside valid targets cancels cleanly, removes indicators, and sends no write.

### Search and collapsed views

Search results omit siblings and ancestors, so they cannot define reliable before/after positions. Disable collection dragging and reordering while search is active. Keep context actions, Move to…, and schematic drops available on results; Move up/down explains that clearing search is required.

Offer a visible “Clear search to reorder” hint when applicable. Keep Sort this level alphabetically available in search results, resolving the target's real parent and full sibling group on the server rather than sorting only the matches. The expanded desktop tree is the main drag surface. Retain explicit organization actions in the mobile drawer and collapsed sidebar workflows.

## Persistent order and API

### Data model

Add optional `sort_order` to collection records and tree nodes, validated as a nonnegative safe integer when present. Store `child_sort_mode` (`alphabetical` or `manual`) on each collection and `root_collection_sort_mode` on the owner. Missing mode fields mean alphabetical; do not infer manual mode merely from saved ranks. Tree responses include each node's `child_sort_mode` and the root mode as `root_sort_mode`.

Alphabetical groups ignore ranks and use the canonical name/ID comparator. Manual groups use rank with the same comparator as a deterministic fallback. When explicit reordering first changes a group, derive its full display order, apply the insertion, assign contiguous integer positions, and switch that group's mode to manual in one transaction. Reparenting normalizes affected manual groups; source groups retain their modes. Creation and automatic placement obey the destination mode. Resetting to alphabetical changes that group's mode and clears its child ranks atomically. No eager rewrite of existing records is required.

Add an owner `collection_layout_revision`, exposed by `GET /collections/tree` as `layout_version`. Increment it for create/delete/reparent/reorder, changes to sorting mode, and name changes that affect display order. Keep the existing `collection_tree_revision` as the shared transaction guard: schematic membership writes also increment that field, so using it directly as the UI ordering version would create unnecessary conflicts after uploads and membership changes.

Read `layout_version` and nodes in the same DB snapshot. Default missing revision to zero. Extend tree parsing and projections while preserving current membership, schematic, and collection summary contracts.

### Placement request

Add `PATCH /collections/:id/placement` with a server-resolved anchor:

```json
{
  "parent_id": "1123456789abcdef01234567",
  "placement": {
    "type": "before",
    "collection_id": "2123456789abcdef01234567"
  },
  "layout_version": 12
}
```

`parent_id: null` means root. Require one of three placement forms: `before` with a sibling `collection_id`, `end` with no anchor, or `auto` with no anchor. Before/after drags and Move up/down use `before` or `end` and explicitly request manual positioning. The client translates “after” into the next sibling excluding the dragged node, or `end` if none remains. Center/root drops and Move to… use `auto`, which follows the destination mode. Send IDs and version, not a client-authored replacement sibling list. Return the resulting `layout_version`, affected modes, and placement information.

Inside the existing transaction helper:

1. Require collection edit permission and acquire the existing owner/library guard first.
2. Read the current layout revision, graph, and owned collection IDs. Reject a stale `layout_version` with 409 and no applied change.
3. Validate the dragged node, destination parent, and anchor ownership. The anchor must be a different node in the destination sibling group.
4. Check cycles and the depth of the complete moved subtree. Remove the source from its old siblings, resolve the requested placement against the destination mode, and detect no-op placement. A no-op does not switch an alphabetical group to manual.
5. Save parent/order/mode updates and increment the layout revision atomically. Preserve the existing `hierarchy_version` conflict contract for parent changes.

Have create/delete and the existing `PATCH /collections/:id/parent` participate in the same layout rules. Old parent-route requests retain their node-version checks and use automatic placement. Ensure metadata updates cannot directly write parent/order/mode/version fields, and account for renames in alphabetical groups.

Create, delete, parent move, placement, reset, and metadata rename acquire the same owner guard before reading layout state and update layout revision in that transaction. An unchanged-parent compatibility request preserves order/mode as a no-op. New API tree responses expose an ordering capability marker; enable ordering only with that capability and update every API writer before rollout.

### Reset alphabetical sorting

Add `PATCH /collections/order` accepting explicit `parent_id` (null for root), `mode: "alphabetical"`, and `layout_version`. Require collection edit permission and the existing owner transaction guard. Validate the parent belongs to the studio, reset only its complete child group, clear that group's ranks, and increment the layout revision in the same transaction. An already-alphabetical group is a no-op. Resolve this static route before parameterized routes where needed. Use the same conflict/uncertainty handling as placement; future creates and renames remain alphabetical after resetting.

A stale placement prompts a tree refresh and a new drag; do not replay the old insertion automatically. On an uncertain network/commit result, require a fresh tree review before retrying. A confirmed write followed by a failed refresh remains a saved write with a refresh warning. Preserve known tree data and selection through read failures and account/route changes.

## Frontend structure

- Extend `libraryTree.ts` and `library_store.ts` with sorting modes, order parsing, canonical sibling ordering, layout version, placement, and reset-to-alphabetical actions. Use that same order for sidebar branches and child-folder tiles.
- Generalize the existing drag context to a discriminated schematic/collection session. Capture immutable action targets and guard stale account, route, selection, and layout state.
- Keep collection drop-zone calculation separate from folder rendering so it can be verified without duplicating sidebar logic.
- Add one shared sidebar menu/action controller for desktop, search results, and the mobile drawer. Extract reusable collection edit/delete presentation from `CollectionDetails` and retain existing form behavior.
- Centralize disclosure state for individual toggles, Expand all, Collapse all, navigation reveal, and temporary drag-hover expansion. Keep it separate from saved order and existing rail collapse state.
- Index children once per tree snapshot so Expand all does not repeatedly scan the full tree. Measure a larger fixture before adding virtualization.
- Display a temporary insertion preview while dragging, then wait for server confirmation before replacing authoritative tree order. Serialize structural writes and refresh once per completed action.
- Reuse existing semantic tokens, focus rings, menu shell, and form styles from [STYLE_REFERENCE.md](../STYLE_REFERENCE.md).

## Implementation sequence

1. Finish direct single-item drag and 400ms gesture alignment. Add explicit Add to collection and Alt/Option-drag; verify native mouse dragging and existing selection/copy behavior in both layouts.
2. Extract collection-targeted action interfaces and add sidebar menus, ellipsis access, permissions, deletion guards, Expand all, Collapse all, and Reveal current collection.
3. Implement alphabetical/manual modes, backend order fields, layout revision, placement/reset services, and compatibility across structural writers. Verify transactions and races before enabling reorder UI.
4. Add collection drag zones, hover expansion, edge scrolling, root placement, Sort alphabetically, the current-level mode indicator, and keyboard/touch menu equivalents.
5. Run regressions, update usage/context docs, and record actual verification results. Deploy backend support before frontend ordering controls in a separate rollout task.

## Acceptance checks

- Direct unselected drag works with zero selections and with unrelated existing selections. Selected drag includes off-page selections. Click/hold/drag each produces only its intended action, including after repeated successful drops and list refreshes.
- Check 400ms stationary hold with a meaningful below-threshold case, release-click suppression, movement/scroll cancellation, touch, 3D controls, copy cancellation, and cards/rows.
- Root adds, collection moves, existing destination memberships, same-source no-ops, stale sources, rejected batches, and unknown results follow existing membership semantics.
- Explicit Add and Alt/Option-drag preserve the source. Changing/releasing the modifier updates feedback and the final submitted action consistently; test single items and batches in both layouts.
- Right-click B while browsing A targets B for every action without navigating or corrupting A's data. Cover empty space, root, search results, drafts, keyboard focus, mobile ellipsis, permissions, and targets deleted while a menu is open.
- Reorder first/middle/last siblings at root and nested levels; move across parents and back to root; preserve children; verify order survives refresh and is shared between studio users.
- Verify alphabetical defaults for root, nested, new, and legacy groups; consistent case/numeric comparison; sorted create/rename/automatic arrivals; only the explicitly reordered group switching to manual; append/rename behavior in manual groups; and a non-recursive alphabetical reset restoring automatic behavior.
- Expand all reaches hidden descendants; Collapse all closes active ancestors without navigating; Reveal current collection clears collection search and restores the active path. Cover individual overrides, empty trees, disabled controls, refresh/account changes, keyboard access, search mode, and the mobile drawer.
- Test all drop zones, no-ops, self/descendant/foreign drops, subtree depth, hover expansion, edge scrolling, cancellation, and separation from schematic/file drags. Use native browser drag checks as well as pure drop-zone tests.
- Exercise concurrent reorder/reset/create/delete/reparent/rename and schematic membership writes in an isolated transaction-capable test DB. Verify stale layout rejection, atomic source/destination order and modes, old parent-route compatibility, and legacy records without mode/order/revision fields.
- Run frontend build, focused lint, selection/library/membership regressions and browser suites; run affected backend hierarchy/membership/bulk suites. Report existing lint failures and skipped checks separately.

## Scope boundaries

Include direct and batch transfers, add-without-moving, 400ms selection, sidebar context actions, keyboard/touch alternatives, alphabetical defaults, manual ordering, reset to alphabetical, Expand all, Collapse all, and Reveal current collection. Undo, collection multi-select, pinned collections, and native touch dragging are outside this implementation's scope.

Implementing or testing this plan does not authorize deployment or live library data changes.

## Local verification

- Frontend production build and focused lint of sidebar, shared editor, selection, and ordering modules passed. Selection/library, membership draft, summaries, tags, and preview unit checks passed. Full-project lint reports 22 existing errors and 2 warnings outside the focused modules; no new lint findings were introduced.
- Backend checks passed against an isolated MongoDB 7 replica set: 17 hierarchy/ordering, 12 membership, 17 tag, 18 bulk, and 16 collection-summary checks. Coverage includes rank-write rollback, concurrent placement/rename, stale revisions, permissions, old parent-route compatibility, and preservation of schematic membership.
- Chromium's existing Library and schematic-selection suites passed. The drag suite passed native multi-card/off-page moves, cancellation, source no-ops, rejection retention, stale routes, search targets, rows, permission loss, and unknown-result locking. Intercepted drag cancellation uses CDP's explicit `dragCancel` event to complete the browser lifecycle.
- The new `npm run test:library:actions:browser` suite passed direct single/batch/Alt transfers, per-item Add, targeted editor/upload/manage actions, filtered Library invalidation, root/collection menus, clipboard links, shared ordering/reset, folder nesting/root placement, expanded-subtree indicators, deletion guards, mobile ellipsis access, and empty-selection recovery.
- On a 527-node browser fixture, Expand all completed in approximately 0.9 seconds and Collapse all returned to root rows. Indexing 10,000 nodes into sibling groups took approximately 17ms in a separate local probe. These are fixture observations, not capacity guarantees; virtualization was not needed for this pass.
- No application records were migrated or modified by these tests. New ordering controls require `ordering_version: 1` from the updated backend; every API writer must be updated before rollout.

Reproduce browser checks with a local Vite server using `VITE_BACKEND_URL=http://127.0.0.1:4179` on port 5194. The browser suites mock API requests and use the sibling server repository's Puppeteer. Backend suites use only their explicitly guarded local test database names; see the backend hierarchy runbook for replica-set setup and environment variables.
