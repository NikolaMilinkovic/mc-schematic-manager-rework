# Schematic card context menu and bulk selection plan

Updated: 2026-12-04. Status: implemented locally; verification results are recorded below. Not deployed.

Revised after the [adversarial review](schematic-card-selection-adversarial-review.md). Findings 1–7 informed implementation and regression coverage. See [usage and verification](../schematic-card-selection.md).

## Scope

Update schematic card view in the library and collection details. Replace card action buttons with a context menu and add selection mode with bulk actions. Row view retains its actions and adds a far-right checkbox, selected highlighting, hold-to-select, and the shared bulk toolbar; backend fixes also apply to existing callers.

This revision replaces the earlier top-left checkboxes and green background proposal. Selected cards use the existing copy-success overlay and a green border.

## Card actions and context menu

- Remove the Get schematic, Edit, Download, Delete, and Remove from collection buttons from each card.
- Keep normal card click behavior: copy the schematic command when permitted, with the current temporary success animation.
- Keep the existing 3D preview control.
- Right-click opens a title-free context menu with Select first, then permitted Edit, Download, Remove from collection, and Delete actions. Copy schematic is not a menu action. The menu top-left corner is anchored exactly to the cursor with no offset, flip, or shift. Remove from collection appears only within a collection. Apply the relevant permissions to each action.
- Context menu actions affect the clicked schematic. Bulk toolbar actions affect the selected set. Opening the menu must not copy or toggle a card.
- Right-clicking another card must not silently change the selected set. Select checks the target card; if already selected, leave it selected.
- Support keyboard context-menu access with the Context Menu key and Shift+F10. Mouse and touch users can also hold the primary press for 0.8 seconds to select directly; suppress its release click so it cannot copy or toggle again.
- Start hold-to-select after 0.8 seconds with one primary mouse/touch pointer. Cancel on movement beyond 10 CSS pixels, scrolling, pointer cancellation, a second pointer, unmount, or scope change. Do not start it on the 3D control. Suppress only the completed gesture's synthetic click, not the next unrelated tap.
- Keep the menu top-left corner at the cursor, restore focus on close, and close on Escape or outside interaction. Selecting a menu action must not bubble into the card click handler.

## Selection behavior and appearance

- Context menu → Select enters selection mode and selects that schematic.
- Do not render top-left checkboxes, including on unselected cards.
- While selection mode is active, clicking anywhere on a card toggles its selected state: title, image, blank space, or the centered check indicator. Card clicks do not copy schematic commands in this mode.
- The 3D preview control is the exception: clicking it opens the preview without changing selection. Keyboard activation of that control must behave the same way.
- Selected cards display the same black translucent backdrop, centered circular badge, and animated checkmark currently used after Get schematic. Play the entrance animation when selected, then retain its completed appearance until deselected. Do not loop or auto-dismiss it.
- Selected cards also have a green border. Keep the normal card background; do not add the previously proposed green background tint.
- Deselecting removes the overlay and restores the normal border. Unselected cards retain their normal appearance.
- Reuse or minimally extend `SchematicCopySuccessIndicator` and its styles. Its existing `visible` prop already supports retaining the overlay; the current copy handler supplies the 900 ms timeout. Persistent selection must not share that timeout or depend on clipboard success.
- Keep copied feedback and selected state separate. Entering selection mode clears or suppresses transient copy feedback; a previous copy timeout must never hide a selected overlay. Leaving selection mode must not show stale copy feedback.
- Give each copy request an AbortController and a request/session generation. Invalidate requests and clear feedback timers on entry/exit of selection mode, scope change, and unmount. Check freshness immediately before clipboard write and again before toast, copied-state update, and timer creation. An already-started clipboard write cannot be recalled; suppress subsequent obsolete feedback. Move these effects out of the current unconditional helper or make the helper accept cancellation/freshness checks.
- Keep the overlay non-interactive (`pointer-events: none`) so clicks reach the card and 3D control. Keep the 3D control visibly above the selection backdrop, usable on both selected and unselected cards.
- Use a non-interactive card container with a native primary-action button and a sibling 3D preview button. A transparent primary button can cover the card surface, with title association and the preview above it; do not nest interactive controls inside a button or an element with `role="button"`. The decorative overlay remains non-interactive. Avoid duplicate parent/button click handlers.
- Keep the primary button focusable independently of copy permission, with an accessible schematic-name label and `aria-haspopup="menu"`. Before selection mode, Enter/Space copies when permitted; otherwise it opens the menu. During selection mode it toggles once, exposes `aria-pressed`, and updates its label. Context Menu/Shift+F10 opens the menu in either mode. Preview keyboard events affect only the preview.
- Restore focus to the invoking control when a menu/dialog closes. If it was removed, focus the next card's primary control, then the previous card, then the toolbar/list heading. Keep focus visibly identifiable above the overlay.
- Respect reduced motion while retaining a fully drawn checkmark. The current SVG relies on animation to change `stroke-dashoffset`; provide its final value explicitly when animation is disabled.
- Deselecting the last item or choosing Clear selection exits selection mode automatically. Hide the controls when no items are selected; normal eligible card/row clicks copy again. There is no Done button.
- Release animation-only `will-change` hints after entrance. Profile the retained backdrop/filter on a full selected page; preserve the requested appearance without continuous animation or excessive compositor layers. A selected card remounted after paging may show its completed selected state without replaying entrance; ordinary rerenders must not restart it.

## Selection toolbar and scope

- Show the toolbar above card or row lists only while at least one schematic is selected.
- Use Selected: N, Select page, Clear selection, Download, Move to collection, Remove from collection, and Delete, with no Done button.
- Hide the toolbar with zero selected. Hide unavailable actions according to permissions and collection context.
- Keep all controls in one row above the scrolling list, with horizontal overflow on narrow screens. Use the same semi-transparent surface as other page elements and the same default button style for Delete as other actions.
- Keep selected IDs in parent-level state shared by the card grid, toolbar, and dialogs, not inside individual cards. Use stable schematic IDs, independent of progressive rendering and card mounts.
- Preserve selection across pagination. The count includes selected items on other pages; make that scope clear before destructive actions.
- Select page selects all loaded results for the current server page, including cards not yet mounted by progressive rendering. It does not select all matching server results.
- Clear selection and exit selection mode when search, tags, collection filters, collection route, account/studio, or card/row layout changes. A refresh within the same scope should not silently discard failed selections.
- Define a scope key from actor/account epoch, studio, route/source collection, committed search, canonical tag/collection filter IDs, and layout. Page number is excluded. Increment the session generation on every reset, including A → B → A transitions. For debounced search, invalidate open confirmations and block bulk submission immediately when draft search differs from committed search; reset selection when the new search commits.
- Selection cap: 500 unique IDs. Always allow deselection. Select page adds the entire remaining page only if it fits; otherwise add nothing and explain how many slots remain. Individual selection stays available up to the cap.
- Keep minimal selected-item metadata for counts and review of off-page items, but use only frozen IDs as API targets. Never infer that an off-page ID was deleted merely because it is absent from the latest page.

## Dialog and mutation lifecycle

- When opening Delete, Remove, or Move/Add, freeze selected IDs, count, source collection ID/name, actor/studio, and scope generation. The dialog displays and submits exactly that snapshot. Destination is chosen in the Move/Add dialog and frozen on confirmation.
- Lock selection while the dialog is open. Cancel unlocks it without changes. A scope change closes and invalidates every unsubmitted dialog. Recheck generation and draft-search state immediately before dispatch; an obsolete confirmation sends no request.
- Direct Download snapshots immediately on invocation. Prevent duplicate submissions and conflicting card/menu mutations while any bulk request is active; Clear selection and selection changes are disabled during execution. Preview remains available and does not affect the snapshot.
- Navigation/account changes can discard local state but do not undo a dispatched mutation. Abort optional reads/download assembly where possible; never interpret an aborted mutation response as proof that the server did not commit. Ignore obsolete feedback and mark affected data stale for the appropriate account/scope on its next read.
- Successful single-item Delete/Remove also reconcile selection and close dialogs targeting that item. For an edit during selection mode, conservatively clear selection and invalidate pending dialogs after confirmed save; a failed/cancelled edit preserves selection. This avoids guessing whether changed tags/memberships still match off-page filters.

## Bulk action behavior

| Action                 | Behavior                                                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Delete                 | Confirm the count and permanent deletion. Delete the entire batch and remove its library/collection references in one DB transaction; any validation/write failure aborts the batch. |
| Remove from collection | Available only inside a collection. Confirm the count and collection name. Remove only links from the current collection; retain the schematic assets and other memberships.         |
| Download               | One ZIP of original files, with at most 50 items, 64 MiB total original bytes, and 65 MiB final ZIP bytes by default. Keep selection when complete or rejected.                      |
| Move to collection     | Inside a collection, choose a destination, then atomically add destination memberships and remove current collection memberships. Preserve memberships in every other collection.    |
| Add to collection      | In All schematics, use this label instead of Move because there is no single source collection. Add destination memberships without removing any existing memberships.               |

Inside a collection, Move removes only that source membership. In All schematics, Add changes no existing memberships. An explicit collection filter on All schematics does not become a move source. These semantics and the 500-item selection cap are the defaults for implementation.

- The destination picker shows collection paths so identically named nested collections can be distinguished. Exclude the current source collection and reject source = destination on the server.
- Adding an existing destination membership is harmless. A selected schematic already in the destination can still be removed from the source during a move.
- Validate source memberships inside the guarded move transaction. If any selected asset is absent from the source, reject the entire move with a conflict; do not silently convert it into an addition.
- The move dialog shows source, destination, and selected count before submission. Cancellation preserves selection.
- Do not perform a move as two independent browser requests. A failed destination addition must never leave the source links removed.

## Shared DB coordination and deletion service

- Create a shared transaction guard using the existing owner's `collection_tree_revision` increment, already used by hierarchy writers. The increment must be the first DB operation within each participating transaction. Reload current owner references after acquiring it and pass the same session to all validation and writes. Factor guard acquisition for membership writers without forcing unnecessary full-tree reads. No new schema field or migration is required.
- Every mounted writer that can add/remove schematic links must use this guard: the membership picker/delta endpoint, `removeSchematicFromCollection`, new move/add/remove handlers, upload/edit linking through `linkCollections`, and single/bulk schematic deletion. Existing collection create/move/delete writers must retain the same owner guard. Audit all callers, including the upload-to-collection alias; no active unguarded link writer may remain. Leave unmounted legacy modules outside this change.
- Schematic upload's asset creation and owner-library reference addition must commit together under the guard. Schematic edit's asset DB transaction also acquires it before tag/asset writes. Preserve existing conflict/version checks and tag transaction behavior. FAWE/S3 work remains outside transaction callbacks.
- Preserve upload/edit's existing saved-asset-with-link-warning behavior: post-save collection linking runs through a guarded transaction, revalidates asset existence/studio and target collection ownership/existence, and applies explicit deltas. If the asset or collection disappeared, report a link warning; never recreate a reference. Any bounded retry starts a fresh guarded transaction and revalidates. An absent removal is harmless; an unavailable addition is not applied.
- Acquire the guard before tag/asset/collection writes consistently. Retry transaction callbacks only through the existing transaction helper, within its deadline. Keep callbacks sequential, free of external side effects, and derive results only after confirmed commit. Reading an asset inside an otherwise uncoordinated transaction is not an adequate deletion guard.
- Validate all source/destination IDs, asset existence, and memberships within the guarded move transaction. Apply deltas against DB-current arrays; disjoint changes survive and same-ID changes follow commit order. A missing/deleted destination or source conflict aborts the whole batch.
- Replace the existing single-item deletion implementation with a shared service used by single and bulk routes. Enforce `schematic.remove_schematic` on both routes. The current handler lacks that check and performs separate destructive writes; it must not be reused unchanged.
- Bulk deletion uses one guarded transaction for the complete batch: validate all requested assets in the current studio, capture only IDs/image keys, remove owner references, pull IDs from the owner's current collections, and delete assets. Exclude binary file fields from validation/deletion reads. A definite failure rolls everything back. Preserve compatible single-route success status and its request shape.
- After confirmed commit, clean up captured image keys outside the transaction with bounded concurrency. Cleanup failure produces a successful deletion plus a warning; it does not restore selection or suggest repeating deletion. On unknown commit, do not delete images, claim success, or retry automatically; reconcile first. Log cleanup failures for later repair; no durable job system is added in this scope.

## API contracts and validation

| Route                                             | Request and atomicity                                                                                                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /schematics/bulk-delete`                    | `{ schematicIds: string[] }`; one all-or-nothing deletion transaction.                                                                                                     |
| `POST /schematics/bulk-move`                      | `{ schematicIds: string[], sourceCollectionId: string, destinationCollectionId: string }`; one all-or-nothing move transaction.                                            |
| `POST /schematics/bulk-download`                  | `{ schematicIds: string[] }`; authenticated, bounded archive preparation and response as described below.                                                                  |
| Existing `POST /add-schematics-to-collection/:id` | Preserve `addedSchematicIds`/`removedSchematicIds`; add guarded validation/writes and compatible result fields. Bulk Add sends only additions; Remove sends only removals. |

- Register new static routes before matching parameterized routes. Require authenticated callers, action permission, valid collection ownership, and same-studio assets. Use `collection.edit_collection` for membership operations and `schematic.download_schematic` for ZIP export. Keep selection/menu focus independent of `get_schematic`. Keep existing preview access behavior; do not put an export-only permission check on the shared file loader that also powers 3D preview.
- Cap raw submitted ID entries before deduplication: 500 for delete/move, 500 combined for membership delta, 50 for ZIP. Then validate ObjectId strings, canonicalize/deduplicate IDs, reject overlapping addition/removal sets, and reject empty bulk requests. A 500-schematic move is one 500-ID list, not a 1,000-entry membership delta. Do not auto-split oversized batches.
- Addition, move, and deletion require all targets to be currently available in the studio. Any unavailable ID rejects the complete batch with `409` and `UNAVAILABLE` entries for those submitted IDs; valid targets are marked `BATCH_REJECTED`, not succeeded. Never distinguish foreign IDs from missing IDs in responses.
- Removal validates the owned target collection and permission, but deliberately permits already-absent/deleted schematic references and treats them as successful no-ops. It only pulls explicitly supplied IDs from that collection and returns no foreign asset information. This exception preserves safe cleanup and idempotency.
- Mutation responses expose `outcome` (`committed`, `rejected`, or `unknown`), `succeededIds`, `failed` entries with `{ id, code }`, `unknownIds`, `warnings`, and `message`. For valid requests, each canonical submitted ID belongs to exactly one outcome set. A committed batch includes every ID in `succeededIds`; a rejected batch has none succeeded; an uncertain batch puts all IDs in `unknownIds`. Invalid request shapes can return only a validation error because valid target IDs cannot be established.
- Use `200` for new committed mutation batches, `400` for malformed/oversized ID input, `401/403` for auth/permission failures, `409` for unavailable/conflicting targets, and `503` for transaction admission/deadline failure. A definite abort has `outcome: rejected`; an unknown commit has `outcome: unknown` and code `BULK_OUTCOME_UNKNOWN`. Never automatically retry either response. A network failure without a trustworthy response is also unknown. Preserve existing single-route success status compatibility.
- Extend the delta route's current message/collection-ID response with compatible outcome fields and retain its all-or-nothing behavior. If one addition fails validation, no valid addition is reported applied. Add a frontend adapter; never infer partial success from the existing invalid-addition list.
- Frontend bulk helpers return structured outcomes without per-item toasts or refreshes. Extract/reuse the existing membership transport separately from `updateCollectionMembership`'s automatic refresh; its manager-facing wrapper can keep its existing behavior. Exactly one bulk coordinator owns aggregate messaging, selection reconciliation, and refresh.

## Bounded ZIP delivery

- First version uses authenticated fetch and a bounded blob download. Defaults: 50 files, 64 MiB aggregate original bytes, 65 MiB final archive bytes, one archive preparation/transfer per API process, and a 120-second preparation deadline. Allow deployments to lower limits and return current limits in errors. Raising the 65 MiB browser ceiling requires an explicit client/server change and renewed memory verification. Check compatibility with actual host memory/time limits during verification. No download tickets, public token URLs, or background job system.
- Reject requests over the item cap with `400`; reject byte limits with `413`; reject a busy archive slot with `503`. Keep the user's selection and explain that fewer files must be selected. Validate permission and all asset availability before generating anything. An unavailable item rejects the whole archive; do not silently omit it.
- Query a manifest containing IDs, original filenames, content hashes, and binary lengths via a DB projection/aggregation, without loading all binaries. Freeze the manifest and deterministic safe ZIP entry names. Strip path components, control characters, absolute/traversal paths, and resolve filename collisions; use the existing schematic-name/extension fallback when necessary.
- Build the complete ZIP into a private per-request temporary file. Fetch one binary at a time using studio ID, asset ID, and the manifest content hash; validate actual buffer length and hash against the manifest. A replacement, deletion, missing buffer, or limit violation aborts preparation before response headers and returns a structured error. No multi-file binary array or unbounded parallel read is allowed.
- ZIP entries use the captured manifest names and original bytes verified against each manifest hash. This is a frozen content manifest, not a database-wide snapshot: once bytes are captured, later replacement/deletion does not invalidate those captured entries. A file changed before capture rejects the request. Enforce original-byte and output-byte budgets during assembly, including ZIP overhead.
- Await archive finalization, inspect final size, and only then send `application/zip`, safe attachment filename, and exact `Content-Length`. Expose required response headers through CORS. Stream the finalized file with backpressure; remove temporary files and release the slot on completion, timeout, error, or disconnect, with startup cleanup for abandoned files in the dedicated temporary directory.
- The browser reads response chunks with an explicit 65 MiB ceiling, verifies received bytes match `Content-Length`, and only then constructs the Blob and triggers a download. Bound retained chunk/blob copies within the tested memory budget; reject missing/invalid length or incomplete transfer. Do not blindly reuse unbounded `response.blob()` for this endpoint.
- After a complete response, report only that the download was started. Do not claim the browser saved the file. Interrupted transfer creates no download link and no success toast; revoke object URLs after the browser has had a chance to consume them. Download success/rejection preserves selection.

## Selection results and refresh

- Use one aggregate message per operation. On committed mutation, remove all succeeded IDs from selection. On rejected batch, retain unaffected/valid selections for review; discard server-confirmed unavailable IDs with an explanation. Membership removal no-ops count as success. When reconciliation empties the selected set, selection mode ends and the toolbar disappears automatically.
- On uncertain response, retain IDs with an explicit unknown status, invalidate affected reads, and require reconciliation before another mutation of those IDs. Do not automatically retry or infer that this particular request committed solely from later membership state, which another user may have changed. After reload, require a fresh selection/confirmation for any new attempt. No exactly-once execution or durable operation ledger is promised.
- Refresh visible affected schematic lists, collection contents, collection summaries/counts, and library data once per completed batch. Mark nonvisible scopes stale. Add last-valid-page clamping to the global schematic store, reusing the collection-detail pattern; a clamp can require one corrective page read within that refresh cycle.
- Preserve store request IDs, account epochs, and route guards. Completion in an old scope must not replace new route/account data. A committed mutation followed by failed refresh remains successful and reports “Saved; reload to refresh”; it must not restore succeeded IDs as retry candidates.
- Reuse existing dependencies where suitable; add a ZIP dependency only if needed. No schema migration is expected.

## Implementation order and files

1. Audit all schematic/reference writers in both repositories. Implement the shared owner guard and transaction order in backend membership helpers, upload/edit/linking, and single deletion; retain hierarchy participation. Prove the paused-addition/deletion race is closed before adding bulk UI.
2. Implement the shared atomic deletion service, guarded move handler, compatible membership outcomes, and bounded ZIP endpoint. Add focused backend contract/concurrency/failure tests.
3. Define frontend scope/session state, immutable dialog snapshots, outcome adapters, and the single refresh coordinator. Update stores for invalidation and global page clamping.
4. Add context menu, sibling primary/preview controls, cancellable copy handling, and mode-aware input to `src/pages/browse_schematics/components/SchematicCard.tsx` and its action helpers.
5. Reuse/extend `SchematicCopySuccessIndicator.tsx`, `schematic-copy-success-indicator.scss`, and `schematic-card.scss` for persistent selected appearance, green border, reduced motion, and preview/focus stacking.
6. Add a shared selection toolbar and destination/confirmation dialogs. Integrate with `BrowseSchematics.tsx` and `CollectionDetails.tsx` and their existing layout styles. Wire bulk operations and single-item reconciliation; retain row actions while adding row selection, and preserve manager/upload/edit response compatibility.
7. Run the checks below and record results. Preserve unrelated uncommitted changes in both repositories.

## Verification and acceptance criteria

- Card action buttons are gone. Right-click menu works near viewport edges and supports keyboard and touch. Single-item actions retain existing behavior and permission rules.
- Select enters selection mode and checks the target card. There are no top-left checkboxes and no green background tint.
- Title, image, blank space, and checkmark-area clicks all toggle exactly once without copying. Keyboard activation also toggles once.
- 3D preview works on selected/unselected cards, stays visible above the overlay, and never toggles or copies, including via keyboard. Opening/closing it preserves selection.
- The existing black backdrop and centered check animate in, then remain beyond the copy animation's 900 ms timeout. Green border persists through hover/focus. Deselection removes both selected visuals.
- Copy success still auto-dismisses outside selection mode. Delay responses until after Select, Clear selection, A → B → A navigation, account switch, and unmount: stale responses cannot initiate clipboard writes or emit feedback. Invalidate work that has already started without claiming to recall a clipboard write.
- Reduced-motion mode shows a complete static checkmark. With copy disabled but download/collection-edit enabled, keyboard users can reach the menu, select, toggle once, and use the sibling preview control. Inspect the accessibility tree and focus fallback after deletion. Profile the retained overlay on a full selected page.
- Paging preserves selections and counts; Select page includes progressively rendered items. Scope changes reset correctly. The cap still permits deselection, and zero selected exits selection mode and hides the toolbar. Row checkbox clicks toggle once without copying, selected rows are highlighted, and a 0.4-second hold selects either layout without a second action on release.
- Bulk actions include off-page selections. Confirmations freeze accurate IDs/counts/source; queued search debounce or scope change invalidates them before dispatch. Cancellation preserves selection; busy state blocks duplicate work. Single-menu mutations and successful edits reconcile selection as specified. Long press cancelled by scroll/movement/3D interaction produces no menu or accidental copy/toggle.
- Removing collection links retains assets. Moving preserves unrelated memberships, handles existing destination membership, and commits both membership changes or neither. Foreign, missing, stale, and unauthorized targets receive accurate outcomes.
- Use deterministic two-process race tests. Pause an addition before guard acquisition, commit deletion, then resume: fresh validation must reject the addition. Also pause after guarded validation and start deletion: it must wait/retry or abort rather than bypass the guard; release the addition and assert the final deletion removes every reference. Repeat through picker and upload/edit linking. Test move against source removal, destination deletion, asset deletion, and disjoint membership updates. Preserve BSON ObjectId arrays and unrelated links.
- Single and bulk deletion reject members without removal permission. Inject asset/owner/collection write failures: the complete batch rolls back. Inject external cleanup failure after commit: report success plus warning. Unknown commit/network outcome causes no blind retry or premature image deletion.
- Mixed valid/unavailable additions/deletions report zero applied; already-absent removals are successful no-ops. Verify per-ID outcome partition, duplicate/raw limits, 500-item moves, legacy response compatibility, one refresh cycle, emptied-page clamping, and committed-write/failed-refresh messaging.
- ZIPs contain verified original bytes with safe unique names. Check limits at, below, and above 50 items, 64 MiB original bytes, and 65 MiB archive bytes. Replace/delete files between manifest and capture, interrupt preparation/transfer, and exceed actual bytes after preflight. No corrupt download link or false success message appears; temporary files and slots are released.
- Measure server/browser memory near ZIP caps and browser retained-overlay cost. Verify host deadlines, concurrent archive admission, archive filename collisions/traversal handling, response headers through CORS, and exact response-length validation.
- Add focused frontend selection/lifecycle tests, browser interaction checks, and backend authorization/bulk/transaction/archive tests. Use an isolated transaction-capable test DB for mutation tests.
- Run frontend build/lint plus relevant existing membership, summary, library, and preview checks; run affected backend suites. Report unavailable or skipped checks accurately.

## Rollout

Deploy backend support before enabling frontend bulk controls. Roll the shared guard out to every active API process before enabling bulk writes; mixed old/new writers cannot provide the concurrency guarantee. Drain old processes/in-flight old writers during deployment. Keep single-item routes and existing picker/upload/edit responses compatible. Rollback must retain coordinated backend writers while bulk features are enabled; do not run new bulk deletion alongside old unguarded writers.

This plan changes UI and API behavior only; it authorizes no deployment or production data mutation.

## Review finding resolution map

| Finding                   | Planned resolution                                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1: concurrent writers     | Shared owner guard, complete writer audit, guarded validation, multi-process race tests, coordinated rollout.                        |
| 2: unsafe single delete   | Shared permission-checked service, one atomic deletion batch, post-commit cleanup warnings.                                          |
| 3: ZIP memory/consistency | Numeric item/byte caps, authenticated bounded fetch, frozen content manifest, finalized temporary archive, length and memory checks. |
| 4: stale dialogs          | Scope generations, frozen targets at open, draft-search invalidation, single-item reconciliation.                                    |
| 5: result mismatch        | Explicit all-or-nothing outcomes, compatible delta adapter, no-op removal exception, one refresh owner.                              |
| 6: keyboard/semantics     | Focusable primary action independent of copy permission, sibling preview control, valid pressed state and focus recovery.            |
| 7: late copy              | Request generations, cancellation, freshness checks before side effects, defined menu Copy behavior.                                 |

The review remains a historical artifact. The code and tests implement the resolutions above; the verification record distinguishes local evidence from deployment assumptions.

## Local verification record

- Backend: 18 bulk checks, 12 existing membership checks, and 71 hash/tag/hierarchy/summary/description checks passed against an isolated local MongoDB 7 replica set. Cross-process tests exercise both guarded additions and post-save linking against deletion.
- Frontend: 11 selection/transport checks and 10 library-store checks passed, alongside existing membership, summary, tag, and preview suites. Build and focused lint of selection code passed. Full-project lint reports 24 errors and 2 warnings; comparison against existing source found no added lint findings.
- Chromium: desktop/mobile selection, retained overlay/green border, copy cancellation, 3D exclusion, pagination, ZIP transport, bulk and single actions, rejection/uncertainty handling, stale-dialog invalidation, focus recovery, keyboard access without copy permission, reduced motion, and search/layout reset checks passed with mocked APIs.
- A complete 64 MiB original-byte archive passed; adding one byte rejected it. Measured server RSS increase during that local preparation was approximately 16 MiB. A separate 64 MiB browser transport fixture passed with approximately 111–123 MiB additional aggregate Chromium process RSS across runs. A page of 100 selected cards remained usable; measured JS heap deltas varied with garbage collection, reaching approximately 23 MiB in one run. These are observations for the test fixtures, not fixed memory ceilings or host capacity guarantees.
- The existing library browser regression suite also passed, including row actions, collection navigation, conflict recovery, mobile layout, read-only members, and draft retention.
- No production data writes, deployment, schema migration, or unrelated user-change cleanup occurred. Actual hosting request/memory/temp-disk limits remain a deployment check.

## Selection UI refinement

Cursor-aligned menus now place Select first and omit title/Copy. The translucent toolbar shows Selected: N in one scrollable row and disappears automatically when selection is empty; there is no explicit exit button. Rows share bulk operations through far-right checkboxes and green highlighting. Both layouts support a 0.4-second primary mouse/touch hold, with cancellation for movement/scrolling and no release-click copy/toggle.

Refinement verification: build and focused lint passed; all 11 selection tests plus both desktop/mobile browser suites passed. Browser coverage checks exact menu coordinates/order, automatic exit, row checkbox/bulk behavior, toolbar styling, and mouse/touch hold cancellation/release. Full-project lint now has 24 existing errors and 2 warnings; no new selection lint findings.
