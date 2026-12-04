# Adversarial review: schematic card selection plan

Reviewed: 2026-12-04.

Target: [Schematic card context menu and bulk selection plan](schematic-card-selection.md).

Verdict: revise before implementation. The requested selection appearance is well specified. The remaining risks concern mutation consistency, bulk download delivery, and selection lifecycle. This is a source-based review of a plan, not a finding that unimplemented code is already broken.

P1 means a gap that can permit unauthorized actions, inconsistent data, unintended mutations, or an unusable bulk download. P2 means a correctness or accessibility gap that needs an explicit implementation decision and regression coverage.

## 1. P1 — A transaction in the new delete/move handler does not protect against existing membership writers

**Plan:** API and state handling requires consistent deletion/reference cleanup and proposes reusing the membership-delta endpoint. It does not identify every writer that must participate in the consistency protocol.

**Evidence:** Backend `routes/api/collection/addSchematicsToCollection.js:12` validates schematic existence before its separate collection update at line 25. `utils/schematicWrites.js:30` adds/removes collection links without a transaction or existence check. Schematic upload and edit call that helper after their asset transaction commits (`uploadSchematic.js:59`, `updateSchematic.js:60`).

**Failure:** A membership request validates schematic A. Bulk deletion deletes A and removes its references, then commits. The earlier membership request now writes A back into a collection. A dangling reference survives even if the new deletion handler used a transaction. Validating source membership outside a move transaction similarly permits a stale move to operate on an asset removed in the meantime.

**Required revision:** Define the shared coordination rule and name all participating writers: membership picker, upload/edit linking, single/bulk deletion, move, and collection deletion as applicable. Perform source/destination/existence validation inside the transaction that changes the links. Add a shared write guard or equivalent serialization where validation must conflict with deletion; merely reading an asset in a transaction is insufficient. Preserve unrelated concurrent membership edits through delta writes. If broader coordination is deferred, narrow the promised guarantee and document the surviving race explicitly rather than claiming full consistency.

**Verify:** Deterministically pause an addition after validation, finish deletion, then resume addition; no dangling reference may remain under the chosen guarantee. Exercise move against concurrent source removal, asset deletion, and destination deletion. Use separate API processes to ensure the solution is not only an in-process mutex.

## 2. P1 — The existing single-item deletion handler cannot be reused unchanged

**Plan:** Context-menu actions retain existing behavior; implementation step 5 proposes reusing deletion helpers, while the API section specifies permission checks and committed DB cleanup.

**Evidence:** Backend `controllers/schematics/methods/removeSchematic.js:9–37` has no `remove_schematic` permission check. It deletes the asset, updates the owner, updates collections, and deletes the S3 image in separate awaited operations. Any later failure returns HTTP 500 after earlier changes already committed. `routes/api/authenticateUser.js:4–23` authenticates the caller but does not enforce action permissions. This is a pre-existing problem, not a regression introduced by this plan.

**Failure:** A member without removal permission can call the single-item route directly. A collection update failure can leave a deleted asset referenced by collections. An image cleanup failure can tell the UI that deletion failed even though the asset is gone. Moving the button into a menu does not correct these paths.

**Required revision:** Explicitly put single-item and bulk deletion through a shared permission-checked deletion service, with DB deletion/reference changes committed together and external cleanup afterward. Define whether bulk deletion uses one transaction per item or one transaction for the batch, and make result semantics match. Keep external side effects outside transaction callbacks. Do not present the current handler as an already-safe helper.

**Verify:** Unauthorized requests to both routes change nothing. Inject failures into owner/reference writes and S3 cleanup. A definite DB abort leaves the asset and links intact; committed deletion plus cleanup failure returns success with a warning.

## 3. P1 — ZIP server streaming does not bound browser memory or define a consistent download

**Plan:** ZIP delivery is required, but count/byte limits and the actual browser transport are deferred to implementation.

**Evidence:** Frontend `schematic-card-methods.ts:16–35` fetches with an auth header, buffers the complete response with `response.blob()`, and triggers a blob URL download. `src/lib/custom_fetch.ts` supplies the token through the `authorization` header. A plain download link cannot reuse that header-based request. Backend `models/schematic.js:17` stores full binary buffers in each document; there is no persisted file-length field in that model.

**Failure:** Reusing the single-file browser helper for an archive buffers the entire ZIP even if the server streams it. With 500 selected items and the documented default 10 MiB upload limit, original input bytes can approach 4.9 GiB. A preliminary size check can also become stale if files are replaced before their bytes are read. A response that terminates after a file disappears can yield a corrupt archive rather than a useful JSON error.

**Required revision:** Choose the first-version transport now. A simple option is authenticated fetch plus a deliberately small, configurable aggregate-byte cap, accounting for archive overhead and browser memory. Define the numeric defaults, over-limit UX, and whether unavailable items reject the whole request before streaming. Project metadata and binary lengths without fetching every binary; then read files in a bounded sequence. Detect changed/missing files and enforce the actual byte budget while generating the archive. Define whether the archive is a snapshot or the latest bytes read per item. Do not claim the browser has saved a file when only the response or download trigger completed.

**Verify:** Measure server and browser memory near the chosen cap. Replace/delete a file between metadata validation and binary read. Cover duplicate/path-like names, oversized input, client cancellation, midstream failure, and absence of a false success toast.

## 4. P1 — Open confirmation dialogs are not bound to a selection scope or frozen target set

**Plan:** Selection clears on scope changes; selected IDs are snapshotted when an action starts. The plan does not specify whether that happens when a dialog opens or only on confirmation, or what happens to an already-open dialog after scope changes.

**Evidence:** Browse search is debounced (`BrowseSchematics.tsx:113–130`). Existing edit/preview dialogs are controlled by independent state in the list containers. The new bulk dialogs will need their own invalidation rules.

**Failure:** A delete confirmation opens for N items. A pending search debounce changes the scope and clears selection while the dialog stays open. Confirm can now operate on an old snapshot or a different live selected set. Neither is reliably the set represented by the dialog. Single-item Delete or Remove from collection from a context menu can also leave the same ID selected for a later bulk operation unless selection is reconciled.

**Required revision:** Give each selection session a scope/generation key. Freeze IDs, source collection, and displayed count when opening a bulk dialog. Close and invalidate unsubmitted dialogs on scope changes; recheck the generation before submitting. Once submitted, navigation may discard local state but cannot cancel a committed mutation; suppress obsolete UI updates and invalidate affected data for the next read. Reconcile selection after successful single-item mutations as well as bulk mutations. Specify how an edit that changes collection/filter membership affects a selected item.

**Verify:** Open a confirmation just before a queued search update, switch folders/layouts/accounts, and try to confirm. No obsolete request is sent. Delete/remove one selected card through its menu, then bulk act; the removed target is not silently included again.

## 5. P2 — Existing membership responses do not provide the planned per-ID result contract

**Plan:** Reuse the membership endpoint, return per-ID outcomes, clear successful IDs, retain failed IDs, and reject unauthorized input without partial changes.

**Evidence:** Backend `addSchematicsToCollection.js:12–19` rejects the entire request when any addition is unavailable. A successful save returns only a message and collection ID at line 31. Removals are idempotent and do not validate every removed asset's current existence. Frontend `collections_store.ts:396–455` already wraps the endpoint and performs a refresh internally.

**Failure:** An implementation may treat valid additions as successful when an invalid addition actually aborted the whole save, clear the wrong selections, or refresh twice by combining the existing wrapper with the new bulk refresh coordinator. The blanket same-studio validation requirement also conflicts with retaining harmless removal of already-deleted references unless exceptions are explicit.

**Required revision:** Specify outcome semantics per action. Keep addition/removal/move all-or-nothing where applicable; derive succeeded IDs from the complete submitted set only on confirmed success. On rejected addition, valid IDs remain pending too. Define missing/foreign IDs without leaking foreign asset details and preserve intended idempotent removal behavior. Either extend endpoint responses or provide an explicit adapter. Assign refresh ownership to one layer and make bulk helpers return structured outcomes without per-item toasts. Define raw request length versus unique-ID limits, including 500 moved schematics changing two collections.

**Verify:** Mix one missing addition with valid additions; none are applied or reported as applied. Test already-absent removals, duplicate IDs, source conflicts, all-failed requests, mixed deletion results, and exactly one refresh cycle after a committed operation.

## 6. P2 — Keyboard access is unspecified for users who cannot copy; card semantics may hide the preview control

**Plan:** Selection does not require copy permission, and the card is a keyboard-operable toggle. The semantic structure is left open.

**Evidence:** `SchematicCard.tsx:235–236` assigns `role="button"` and `tabIndex` only when `get_schematic` is allowed. Its 3D preview button is nested inside that card (`:288–300`). The existing parent key handler does not exclude nested targets (`:159–169`).

**Failure:** A member allowed to download or edit collections but unable to copy cannot focus the card to open its menu before entering selection mode. Simply adding `aria-pressed` to the existing button-like parent leaves a nested interactive control with ambiguous accessibility semantics and risks parent/child keyboard handling colliding.

**Required revision:** Choose an explicit accessible structure: for example, a non-interactive card container with separate sibling selection/copy and 3D controls, while routing non-control card surface clicks to the primary action. Make the menu reachable independently of copy permission. Specify a valid role/state pair, labels including schematic names, focus restoration after modal actions, and focus fallback when a deleted card disappears. Ensure the whole-card surface requirement remains satisfied without wrapping the preview in another button-like control.

**Verify:** Keyboard-only and accessibility-tree checks with copy disabled and download/collection-edit enabled. Reach the menu, enter selection, toggle with Enter/Space once, open 3D without toggling, and recover focus after deletion.

## 7. P2 — Clearing copy feedback on entry does not handle a copy request that resolves later

**Plan:** Separate copy and selection state, clear/suppress transient feedback on entering selection mode, and prevent stale copy feedback after exit.

**Evidence:** `SchematicCard.tsx:131–143` awaits a request and then unconditionally sets `copied` and schedules its timeout. `schematic-card-methods.ts:45–68` writes the clipboard and emits a success toast inside the helper. These effects can occur after the user has changed mode or route.

**Failure:** Copy starts, selection mode opens, then the old response arrives. It can overwrite the clipboard, emit a misleading toast, or repopulate transient state that appears after Done. Clearing state only when entering selection mode does not invalidate that completion. The same issue applies to explicit Copy schematic from the context menu while selection mode is active unless behavior is defined.

**Required revision:** Give copy requests a request/session generation and cancellation signal. Check freshness before clipboard write, toast, copied-state update, and timer creation. Cancel/invalidate old work on mode/scope changes and clear timers on unmount. Define explicit menu Copy behavior in selection mode: keep selection, and do not use temporary feedback to hide or resemble a selected overlay on an unselected card.

**Verify:** Delay a copy response until after Select, Done, route change, and unmount. A stale completion changes neither clipboard nor feedback. Explicit menu Copy preserves the selected set and the persistent overlay rules.

## Additional checks

- Reusing the overlay permanently retains `backdrop-filter` and `will-change` on many cards (`schematic-copy-success-indicator.scss:103–108, 134–144`). Profile a full selected page; release animation-only hints after entrance and avoid continuous compositing work where possible without changing the requested appearance.
- The plan correctly calls out reduced motion, preview stacking, off-page counts, and progressive rendering. Keep those acceptance criteria.
- Specify touch long-press cancellation on movement, scrolling, pointer cancellation, and the 3D control. The synthetic-click suppression alone does not cover opening a menu during a scroll gesture.
- Preserve route/account guards in store refresh functions. The current global schematic fetch does not clamp pages after deletions; collection-detail fetching already has a clamping pattern to reuse.

## Review limits and next step

Read the plan and relevant frontend/backend handlers, stores, models, styles, authentication middleware, and transaction helpers. No application code changed, no API/data mutations were performed, and no runtime tests were run. Findings are backed by source inspection; the failure schedules are adversarial scenarios for implementation tests, not claimed runtime reproductions.

Revise the plan to resolve findings 1–7 before implementation, then review the concrete API contracts and concurrency protocol. The original plan remains unchanged so this review is a separate, traceable artifact.
