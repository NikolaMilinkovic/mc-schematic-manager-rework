# Library sidebar plan adversarial review

Reviewed: 2026-12-04.

Target: [Library sidebar actions and collection ordering plan](library-sidebar-actions-and-ordering.md).

Verdict: revise before implementation. Six correctness or interaction gaps need explicit decisions, plus one scale concern needs measurement. The alphabetical/manual rules, membership semantics, leaf-only deletion, and exclusion of Undo remain appropriate.

This is a source and specification review of the implementation plan. Findings describe risks when extending the current code, not claims that the proposed implementation already exists. No application code changed and no runtime regression suite ran for this review. P2 identifies a contract or behavior gap to resolve before its implementation phase; P3 identifies a scale concern to verify before introducing more infrastructure.

## 1. P2 Revision changes need an explicit writer and deployment protocol

**Plan:** Add `collection_layout_revision`, increment it on changes including renames, and acquire the owner guard for placement/reset. The implementation sequence mentions compatibility across structural writers and deploying backend support first. It does not explicitly require the metadata writer to acquire that guard or define capability detection during rollout.

**Evidence:** The existing [collection metadata update](../../../mc-schematic-manager-server/routes/api/collection/updateCollection.js#L54) runs its own tag transaction, updates name/tags/image, and does not acquire `lockLibrary`. The [guard](../../../mc-schematic-manager-server/utils/libraryGuard.js#L5) currently increments only `collection_tree_revision` and returns `_id collections`. The [tree route](../../../mc-schematic-manager-server/routers/collections_router.js#L23) returns no layout version or capability marker. Missing layout fields are planned to default to alphabetical/zero.

**Failure:** Leaving rename on its current path allows an alphabetical layout to change without the corresponding revision changing atomically. A stale drag/reset can then pass the proposed version check. During a mixed deployment, an old tree response is indistinguishable from a genuinely legacy alphabetical tree; old create/parent writers also ignore sorting modes and revision updates. Updating only the new endpoints cannot provide the promised ordering/conflict behavior.

**Required revision:** Name the writer contract explicitly: create, delete, existing parent move, new placement, reset, and metadata rename all acquire the common guard before reading layout state. Apply every order-affecting change and its layout revision increment in the same transaction, with a consistent lock order. Read modes/revisions inside that transaction and extend helper projections accordingly. Update every active API writer before enabling ordering. Add an explicit API capability/schema marker so new clients can distinguish missing fields on legacy records from an unsupported API process; do not silently replace a known manual tree with alphabetical defaults from an older response.

**Verify:** Pause a rename against reorder/reset in separate API processes; either serialize consistently or return the intended stale-layout conflict. Inject failure between name/order and revision writes and prove both roll back. Exercise legacy records on the new API separately from requests routed to an old API implementation. Membership-only writes must retain the plan's deliberate avoidance of layout-version churn.

## 2. P2 Automatic placement changes the meaning of an unchanged parent request

**Plan:** Existing `PATCH /collections/:id/parent` delegates to automatic placement. Automatic arrivals append in a manual group. Only placements that leave the computed order unchanged are rejected as no-ops.

**Evidence:** The [existing Move dialog](../../src/pages/library/Library.tsx#L392) submits the selected parent without checking whether it changed. The same file retains the current parent as an available destination and initializes the selection to it. The [existing parent route](../../../mc-schematic-manager-server/routers/collections_router.js#L49) updates parent/version without changing sibling order.

**Failure:** In manual order `[A, B, C]`, open Move for A and save its unchanged parent. Delegating that request to automatic append yields `[B, C, A]`. A caller that requested no parent change has unintentionally reordered the collection. The proposed generic no-op check does not catch this because appending changes the order.

**Required revision:** Make same-parent requests on the compatibility parent endpoint no-ops that preserve order and mode. Disable unchanged destinations in the Move to… dialog. Separately define whether an explicit center/root drag onto the current parent means append in a manual group or no-op; preserve that distinction through the placement request rather than inferring it from `parent_id` alone. Keep explicit before/end reordering available.

**Verify:** Save an unchanged parent through both the dialog and direct legacy API call for first/middle/last siblings in alphabetical and manual groups. No order/mode change occurs. Test explicit reorder and same-parent center-drop semantics separately.

## 3. P2 Single-item drag needs recovery UI independent of selection

**Plan:** Permit unselected-item dragging without adding it to selection, and retain existing handling for unknown mutation outcomes.

**Evidence:** [Selection execution](../../src/pages/browse_schematics/components/useSchematicSelection.ts#L205) records an unknown result in selection state, and selection interactions are locked while that flag is set. [SchematicSelectionToolbar](../../src/pages/browse_schematics/components/SchematicSelectionToolbar.tsx#L72) returns null for zero selected items before rendering its Reload and review alert. The [transport](../../src/lib/schematicBulkActions.ts#L44) also remembers uncertain IDs independently across navigation.

**Failure:** Drag one unselected schematic with an empty selection, then lose the mutation response. Reusing current result handling sets `unknown` with an empty selected-items map. The toolbar and its recovery button disappear, while interaction remains locked. With unrelated selected items, a failure on the unselected schematic can instead appear to block the unrelated selection without explaining which operation is uncertain.

**Required revision:** Represent the transient operation and its recovery state independently of selected IDs. Render a persistent operation notice even with zero selections, identify affected IDs/source/destination, and provide the existing reload/review action. Define whether the lock is workspace-wide or limited to uncertain IDs and make that policy visible. Do not clear an uncertainty lock solely because selection was empty or a toast expired. Preserve unrelated selections without silently attributing the failed action to them.

**Verify:** Lose a single-item move/add response with zero selection and with unrelated selections. Recovery remains visible after toast expiry and follows the intended navigation policy; retries of uncertain IDs remain blocked. A confirmed save followed by a read failure uses saved/refresh-warning behavior rather than the unknown-result lock.

## 4. P2 Sidebar actions need invalidation of the current query as well as the target collection

**Plan:** Reuse Upload and Manage for a clicked collection without replacing the current route's active collection. Refresh once per completed action, but the plan does not assign invalidation ownership across the reused modals and current workspace stores.

**Evidence:** [Manage saves](../../src/store/collections_store.ts#L441) already call `refreshCollectionsAfterWrite(collectionId)`. That [refresh helper](../../src/store/collections_store.ts#L775) reads collection summaries and refreshes detail only if the target matches the route-bound requested collection. It does not refresh the root schematic query. The broader [schematic workspace refresh](../../src/lib/schematicBulkActions.ts#L112) does refresh the schematic list, collection data, and tree. Existing Upload has a caller-supplied success callback.

**Failure:** Browse Library filtered to collection B. Open Manage for B from the sidebar and remove schematic S. The reused modal can save successfully and refresh collection summaries while the root filtered schematic list still displays S. Similarly, sidebar uploads into a collection used by the current filter can remain absent until manual refresh. This path is newly possible because the action no longer requires navigating into its target collection.

**Required revision:** Define one invalidation owner for sidebar mutations and a small action-to-view matrix: schematic list/current filters, current collection detail, tree/name/order, collection summaries/options, and any detached editor data. Reuse the existing refresh coordinator where suitable, or give modal saves an explicit completion contract so they do not refresh twice. Keep filters, unaffected selection, and editor drafts intact. A write completing after navigation refreshes or invalidates the current relevant query without installing the old target into `activeCollection`.

**Verify:** While Library is filtered to B, manage/upload into B through its sidebar menu and verify the list updates immediately. Also cover unfiltered Library, viewing A while acting on B, navigation during a delayed save, deleted targets, and one refresh cycle per action.

## 5. P2 Native drag cannot provide the promised mutable drag-image badge

**Plan:** Retain native desktop drag/drop and update the drag badge as Alt/Option changes during the gesture.

**Evidence:** The current [drag implementation](../../src/pages/browse_schematics/components/useSchematicSelection.ts#L280) creates an element, snapshots it through `setDragImage`, and removes it on the next frame. The [HTML Standard](https://html.spec.whatwg.org/multipage/dnd.html#dom-datatransfer-setdragimage) restricts `setDragImage` to a writable drag store; that writable mode applies to `dragstart`, not later drag events. Updating the source element or calling `setDragImage` from `dragover` is not a portable way to replace the native feedback bitmap.

**Failure:** Start a Move drag and press Alt over its destination. The target and submitted action can change to Add while the native badge still says Move. The plan promises matching live feedback but leaves an implementation unable to deliver that promise with its current drag-image approach.

**Required revision:** Keep the native image static and action-neutral, such as the item count/name. Display the changing Move/Add action in a DOM status/target indicator and the native `dropEffect`, rather than promising a mutable native image. Determine the final action from the accepted drop event and keep its effect/label consistent. Define how stationary modifier changes update feedback and which desktop browsers will be checked; retain explicit Add to collection as the keyboard/touch alternative.

**Verify:** Start dragging with and without Alt, then press/release it while moving and while stationary over a valid target. Count/name, live action label, accepted operation, and final request agree. Include native browser input; synthetic `DragEvent` tests alone do not exercise the browser bitmap/effect behavior.

## 6. P2 After an expanded folder needs a subtree-aware insertion indicator

**Plan:** The bottom quarter of a collection row means insert after that collection at its parent's level, with a horizontal insertion line. Rendering boundaries for expanded branches are unspecified.

**Evidence:** [FolderBranch](../../src/pages/library/Library.tsx#L83) renders a folder row followed by a nested list of its visible children inside the same list item. The next visible row after an expanded folder is therefore its child, not its next sibling.

**Failure:** Hover the bottom quarter of expanded folder A, which contains child X. An insertion line directly under A's row appears between A and X, but the request inserts after A and its complete subtree. Hover expansion makes this ambiguity more likely because the visible branch changes during the drag. The user can reasonably interpret the feedback as nesting even though the server receives sibling placement.

**Required revision:** Define the visual boundary separately from the row hit zone. Before/after means before/after the target's complete visible subtree at the destination sibling indentation; inside uses a folder highlight. Place the after indicator after that subtree, show the destination parent/path in the live label, and ensure nested row handlers cannot submit a second placement. Recalculate hit zones and indicators after hover expansion or scrolling.

**Verify:** Drag before/after/inside both collapsed and expanded folders, including multiple descendant levels and the last root sibling. The indicator and resulting tree match. Repeat while auto-expanding and edge-scrolling, and ensure exactly one drop handler commits.

## 7. P3 Expand all exposes quadratic traversal and unbounded DOM rendering

**Plan:** Expand all opens the complete loaded tree, with no count or performance budget.

**Evidence:** Every [FolderBranch render](../../src/pages/library/Library.tsx#L78) calls `collectionChildren(nodes, id)`. That helper filters the full node array before sorting. With all N nodes visible, repeated full-array scans grow quadratically; recursion also mounts every visible row. The tree API returns all owned collections and limits depth, not total breadth.

**Risk:** A large studio can make the new Expand all action noticeably freeze the sidebar even though the same tree was usable while collapsed. Merely having all data loaded does not bound render cost.

**Recommended revision:** Build parent-to-children and ID lookup indexes once per tree/order snapshot and share them across branches. Measure Expand all, Collapse all, reveal, and drag hover against a representative large tree, including broad trees and the supported depth limit. Adopt a documented responsiveness target. Add virtualization or an explicit size policy only if measurements justify it; neither is automatically required for the current small studio.

**Verify:** Compare repeated expansion/collapse and drag responsiveness with increasing fixture sizes. Confirm the grouping work is not repeated once per visible node. Record the fixture sizes and observed timings before claiming that the complete-tree operation scales.

## Required plan changes

1. Name every layout writer and its atomic revision/guard rule; define deployment capability gating.
2. Separate legacy same-parent no-ops from intentional manual repositioning.
3. Add operation recovery independent of the selection toolbar.
4. Assign sidebar mutation invalidation to one layer and cover filtered Library queries.
5. Replace mutable native drag-image feedback with a static image and live DOM action feedback.
6. Specify subtree-aware insertion boundaries for expanded folders.
7. Add indexed tree traversal and measure the new Expand all path before choosing further scale work.

This review records the source and plan at review time. Essential fixes were subsequently incorporated into the [target plan](library-sidebar-actions-and-ordering.md); its implementation and verification record tracks the resulting work. The core scope was retained.
