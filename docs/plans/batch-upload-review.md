# Batch upload review implementation plan

Updated: 2026-12-10.
Status: implemented locally and verified with focused automated checks.
Deployment is not included. [Adversarial findings](batch-upload-review-adversarial-review.md)
preserve the original gaps and link their implementation resolutions.

**Usability follow-up (2026-12-10):** review now reuses the visible upload-page
TagsInput/CollectionsPicker fields. Uploaded and Failed groups are independently
collapsible and start open; uploaded/failed/not-processed statuses are green/red/
gray. Completed navbar clicks open review directly; the progress panel is only
for active upload work. Completion popups use a heading and aligned nonzero counts.
A successful Finish removes the acknowledged batch and hides the navbar control
when no other work/results remain. Failed review saves retain their drafts and
navbar access. These decisions supersede earlier compact-picker and post-Finish
result-retention wording.

**Review polish (2026-12-10):** group expansion/collapse animates the list heights
and surrounding layout, including when both groups close. Hidden lists remain
mounted but inert; reduced-motion users receive immediate state changes. Remove
the redundant count line and Dismiss results action. Close preserves drafts;
Finish saves changes and clears the batch. Per-item discard remains available
for failed review edits.

## Objective

Replace the long batch-results list and nested schematic editor with one compact
review window. Users select an uploaded or failed schematic on the left, inspect
and edit it on the right, then use **Finish** to save changes and apply confirmed
deletions. Background uploads remain independent of the review window.

The [background upload plan](background-batch-uploads.md) remains the foundation.
This follow-up supersedes its nested-editor review flow and immediate release of
failed source files. It does not change automatic initial saves or the single-file
manual upload form.

## Decisions and defaults

- Successful batch uploads already exist in the library. Finish updates their
  existing IDs; it never uploads them again.
- Field edits and deletion choices are local drafts until Finish. Changing
  selection, Next/Previous, closing the modal and SPA navigation preserve drafts.
- Delete marks a successful item for deletion and offers Undo. Finish confirms
  the pending deletions before issuing DELETE requests. Existing assets are not
  deleted merely by selecting or closing a result.
- Failed items show their error and an explicit Retry action. Each click schedules
  one new attempt through the existing global worker, with no hidden extra retry.
  Initial batch uploads retain their current one automatic retry.
- A confirmed `SCHEMATIC_DUPLICATE` gets neither automatic retry nor a Retry
  button. Unknown save outcomes remain distinct from confirmed duplicates and
  must be reconciled before another write.
- Closing review never stops uploads, discards drafts or applies changes. Finish
  commits the review; it does not require fixing every failed upload first.
- No user decisions remain. The contracts below describe the implemented upgrade;
  the verification record at the end distinguishes tested behavior from the full
  acceptance specification.

## State, work ordering and progress contracts

Keep result identity separate from execution identity. Reopening an old result
must not make it jump ahead of another batch or accept an old response.

| Record | Required state / invariant |
| --- | --- |
| Result | Stable job/batch ID, original order, source fingerprint, outcome, structured failure, saved ID, ownership evidence and optional review draft. Never reordered just to schedule a retry. |
| Work entry | Unique monotonic execution ID, result ID, enqueue sequence, cycle ID, mode (`initial` or `manual`), attempt ordinal, retry deadline and controller. Initial mode permits two attempts; manual mode permits one. |
| Review | Per-batch selected ID, draft revision, baseline/draft per item, pending delete, capability/load state and commit state. Closing changes presentation only. |
| Commit | Unique commit ID, scope, batch ID, captured revision, immutable mutation intents and per-intent confirmed/rejected/unknown state. Lives above the modal. |

- Schedule work entries in enqueue order. A manual retry appends a new entry at
  the tail, referencing its original result. Initial automatic retry retains its
  work entry and position. Do not use `jobs.find(nonterminal)` on original result
  order for manual retries. Every callback checks scope, execution ID and attempt;
  a reset attempt counter alone cannot reject a late response from an older run.
- Reset old stop flags for an explicit new work entry; retain any uncertain-save
  evidence for reconciliation. Stop snapshots pending execution IDs, finishes
  the whole current attempt and suppresses only that entry's next automatic retry.
- Navbar progress counts work entries in the active cycle, with each initial
  file or explicit retry representing one unit. Automatic retry remains inside
  that unit. Result/group counts describe the latest per-file outcome separately.
  Retrying an old batch joins the current/new cycle even if its batch was reviewed
  earlier; never show `100%` while that work is running.
- Mark workspace data dirty after every confirmed upload/retry/mutation, outside
  the initial-batch notification guard. Keep the initial completion toast once
  per batch; later retry/Finish outcomes update durable state without replaying it.
- Review is initially available after the initial batch settles. Once opened,
  manual retry may make an item active again; keep Review accessible through the
  navbar during that retry or a Finish commit. Other batch completion actions
  must not steal focus or replace an open review. Use an explicit batch switcher
  or defer a cross-batch open request until the user closes/switches review.
- If only a review commit is active, the navbar shows Saving review with its
  settled/total mutation count and opens that review directly. If uploads are
  also active, retain upload progress and show review progress separately in
  the upload panel. Finished uploads open the oldest pending review directly,
  without a results/progress popover. Never mix mutation counts into the file-work
  denominator or automatically interrupt the user with a new review modal.

## Layout and interaction

Use the existing AppModal shell, tokens and controls from
[STYLE_REFERENCE.md](../STYLE_REFERENCE.md) and the
[modal guide](../styles/MODALS.md). Add a feature-scoped class hook to AppModal
only if necessary; preserve existing modal defaults.

Desktop layout:

```text
┌ Review uploads                                      Close ┐
│ Uploaded · 12          │ Small 3D preview │ Name           │
│  Selected schematic   │                  │ Description    │
│  Another schematic    │                  │                │
│  ...                  │ Tags / collections                │
│                       │ File name · status                │
│ Failed · 3            │ Error / warning / pending deletion │
│  Failed schematic     │ Retry or Mark for deletion / Undo  │
│  Duplicate schematic  │                                   │
├ Previous  Next · 3/15                 Changes · 2   Finish ┤
└───────────────────────────────────────────────────────────┘
```

- Width: approximately 1120–1180px, bounded by viewport gutters. Height: bounded
  by `100dvh`; use a fixed header/footer and a flexible body with `min-height: 0`.
  Target no outer-modal or right-pane scrolling at 1280×720 and larger at 100%
  zoom. Approximate left width 250px; preview 240–280px wide and 200–240px tall.
- Left side contains exactly two stacked groups: **Uploaded** and **Failed**.
  Each has its own bounded list scroll area and count. If one group is empty, its
  compact empty state gives available height to the other group.
  Both groups start expanded. Their heading buttons toggle them independently
  with accessible expanded state; Next/Previous reopens the selected group when
  needed. Status text uses green for uploaded, red for failed/unavailable, gray
  for not processed/deleted and amber for pending/unconfirmed.
- Put canceled/not-processed and unconfirmed items in the second group with
  explicit status badges; group count means all unsuccessful/unresolved items.
  Deleted results remain as compact tombstones until review finishes. Counts
  must distinguish uploaded, failed, unconfirmed, not processed and deleted.
- A manually retrying item stays in Failed with a Queued/Retrying badge until its
  outcome is known. Preserve its original rank inside the group. Deleted
  tombstones stay in Uploaded but do not count as currently uploaded assets.
- List rows show a short name or filename, status and unsaved-change/deletion
  indicators. Preserve the full filename in accessible text/tooltip. Selection
  uses stable job IDs; changing name or moving from Failed to Uploaded cannot
  change the selected item accidentally.
- Right top: small live 3D preview on the left; editable Name and Description on
  the right. Below: the same visible tag and collection fields used by the upload
  page, using current studio vocabulary/options. Keep previews, fields and actions in this same window;
  remove the nested Edit Schematic modal from this flow.
- Name is required; description may be cleared and respects the existing server
  maximum. Existing tag validation still applies. Use bounded fields rather than
  growing textareas; large selections can scroll inside the shared fields rather
  than extending the modal. Do not hide those fields behind custom triggers.
  Never clear selections when options fail to load.
- Long errors/warning sets use a concise inline reason plus an accessible Show
  details popover with contained scrolling. Never hide diagnostic text solely to
  meet the no-scroll target. Keep the list selection and footer visible.
- The bottom-right primary action is always labeled **Finish**. Previous/Next
  traverse visible group order, preserving original order within each group;
  disable at boundaries. Display current position. Clicking a list row selects
  it directly; navigation never saves or discards a draft.
- Narrow screens collapse the list into an Items control with the same two
  groups, leaving room for the selected item's preview/form. Footer stays
  reachable. At small heights, browser zoom or large text sizes, allow contained
  content scrolling rather than clipping controls or reducing readable text.
  The no-scroll target must not break accessibility.
- Provide focus-visible rows, accessible list selection and announcements for
  loading/retry/save outcomes. Arrow keys navigate only when the item list has
  focus; do not capture keys from fields, pickers or the 3D canvas.

## Uploaded-item inspection and drafts

1. Load the selected saved record with `GET /schematics/:id` and its memberships
   with the studio-scoped `GET /schematics/:id/collections` contract below.
   Queue summaries are display hints, not authoritative edit baselines. Track
   metadata and membership load/error states separately. Metadata edits may be
   drafted after metadata loads; disable the collection picker until its baseline
   is valid. Metadata-only Finish omits all membership fields if no collection
   edit was made. Never convert a failed membership read into an empty baseline.
2. Fetch `/schematics/:id/file` only for the selected preview and build a File for
   SchematicRendererInline. Do not load binaries or initialize renderers for the
   whole list. Existing preview failure/manual fallback shows a thumbnail and
   inline reason while metadata editing remains usable.
3. Keep one visible review renderer. Dispose it and abort reads when selection,
   scope or modal visibility changes. Do not stop the separate background worker.
   Ignore stale record/binary responses using selected job ID, scope/version and
   an AbortController. Closing review releases its GPU and active binary cache.
   Bound record/membership reads and the complete binary read (including response
   body consumption) with a deadline and size limit; response headers alone do
   not complete a binary request. Failed items show their diagnostic without
   initializing a visible renderer; an explicit retry uses only the worker.
4. Store per-job baseline and draft in session-scoped review state above the
   modal's lifetime. Hydration fills only uninitialized drafts; late responses
   must not overwrite typed input. Dirty comparisons normalize names, optional
   descriptions and unordered ID sets without changing user-visible text early.
5. Retain field drafts, pending deletion, per-item load/validation/mutation error,
   selected ID, batch ID and revision. Isolate different batch reviews. Reopening
   another batch cannot show or overwrite the previous batch's draft.
6. Use the guarded API contract below for Finish. A preflight GET alone cannot
   protect a draft or deletion from a concurrent update. Keep field-level dirty
   intent so conflict resolution can preserve untouched current fields.

### Required API contracts and rollout

These backend changes are prerequisites for mutating through the new review:

| Endpoint | Required contract |
| --- | --- |
| `GET /schematics/upload-capabilities` | Advertise `review_contract_version: 1` only when the guarded read/PATCH/DELETE contracts below are deployed on every serving API process. Existing file-limit fields remain. |
| `GET /schematics/:id` | Return canonical metadata and its version (`__v`), scoped to the authenticated studio. Define a review DTO containing the version; current `Schematic`/`uploadSummary` do not retain it. |
| `GET /schematics/:id/collections` | Validate the ID, resolve the authenticated studio, verify the asset belongs to it, and query only that studio owner's collections. Return `{ currentCollections, schematic_version }` from one DB read snapshot. Foreign/missing assets return 404 without collection names/IDs. A separate metadata read with a different version must be refreshed before baselining a collection edit. |
| `PATCH /schematics/:id` | Review sends `expectedVersion` plus canonical name/description/tag IDs. Only a dirty collection field includes `expectedCollectionIds`, `updatedCollections` and `removedCollections`. Guarded responses return `{ schematic_id, name, description, tag_ids, tags, version, currentCollections, warnings }`, with actual saved values and a version suitable for the next save. |
| `DELETE /schematics/:id` | Review sends JSON `{ expectedVersion }`. Validate a nonnegative safe integer; compare it against the target asset inside the existing locked delete transaction. Version mismatch returns 409/`SCHEMATIC_EDIT_CONFLICT` with no deletion. Retain the existing committed/rejected/unknown bulk outcome contract and warning shapes. |
| `POST /schematics/generate-metadata` | Preserve safe structured failure categories and retry eligibility from the generator instead of collapsing every non-busy error to `SCHEMATIC_METADATA_FAILED`. Distinguish temporary throttling/overload, configuration/quota, invalid generation and permission/validation failures; keep Retry-After. Do not expose provider request bodies or credentials. |

- Both guarded writes recheck studio ownership and the exact current permissions:
  `permissions.schematic.edit_schematic` / `remove_schematic`. UI permission
  checks mirror the server and re-evaluate before every request. Do not infer
  unconditional permission from `role === 'owner'` alone. Read-only results
  remain inspectable when mutation permission is absent.
- Reject malformed/partial guarded payloads before work. Legacy clients omitting
  all new guard fields retain existing behavior. Normalize missing legacy DB
  versions on the server with a matching atomic predicate; never invent a client
  version when the server does not supply one.
- Guarded name fields are validated as plain text and are not HTML-escaped by
  the route. Current PATCH `.escape()` would encode an already stored name a
  second time even for a description-only edit. Preserve an untouched stored
  name exactly; return actual canonical saved text. Keep legacy caller behavior
  isolated and cover apostrophes, ampersands, angle brackets and Unicode in
  round-trip tests rather than repeatedly encoding data for display.
- Guarded metadata and any requested membership delta commit in **one per-asset
  DB transaction**. Acquire the existing library lock, re-read the asset/version
  and current membership set, compare expected values, validate current tags and
  destination ownership, then update metadata/version and the explicit collection
  delta. A changed expected membership set returns a dedicated membership conflict
  before either write. Do not call current post-commit `linkCollections` for this
  guarded path: its separate transactions leave a race and partial commit.
  Other clients keep their existing upload/edit behavior.
- No collection changes means no membership comparison or writes. Dirty
  collections use explicit add/remove intent, preserving unrelated memberships;
  membership read failure cannot block an independent name/description save.
- After a version or membership conflict, preserve the draft and offer Load
  current (explicitly discards only that item's draft) or Reapply my changed
  fields after showing the latest values. Rebase only following this user action;
  never retry a conflict automatically. An unavailable item offers discard of
  its local changes, not deletion of another asset.
- Deploy backend first. On absent/unsupported capability, keep inspection and
  upload retries available, but disable new-review PATCH/DELETE with an upgrade
  reason. An older server otherwise ignores guard fields and can overwrite a
  concurrent edit. Do not silently fall back to unguarded Finish.

Editable fields in this phase: name, description, managed tags and collections.
Replacing the schematic file, uploading a custom thumbnail or saving a newly
rotated preview is outside this review upgrade. Preview interaction is inspection
only; existing asset editing remains available elsewhere.

## Failed-item retry and file lifetime

The previous queue deleted runtime File/prepared data at every terminal result.
This upgrade separates retained retry sources from active runtime, so explicit
retry has a usable file without keeping completed renderers alive.

- Retain retry-eligible failed/not-processed source files in a private session-only map until
  Finish or scope invalidation. Do not persist blobs,
  credentials or base64 images in Zustand display state or browser storage.
  Release confirmed duplicate/permanent-invalid sources immediately. Separate
  retained sources from execution runtime so a terminal result does not look
  like active work or leave an aborted controller attached to a new retry.
- Count retained sources against the existing 200-file / 256 MiB admission cap,
  alongside pending/active jobs. Reject new batches atomically when full; explain
  that finishing reviews releases space. Successful source files can
  still be released; their review preview comes from the saved asset endpoint.
- Keep prepared metadata/thumbnail payloads for save-only retries where possible,
  using a separate bounded cache (32 MiB across retained failed items). The active
  automatic retry's prepared payload must remain reusable. Evict older terminal
  cache entries when needed, retaining source files; explicit manual retry may
  regenerate details after an eviction. No renderer or decoded canvas is retained.
  Account for FormData strings/blobs as well as the file; count an original File
  shared by FormData only once. Keep at most one active review binary, bounded by
  the advertised file limit. Stop releases execution controllers/renderers but
  preserves eligible canceled sources; Finish and logout
  release the associated retained sources/cache. Eviction cannot remove an
  active retry payload.
- Record a structured failure code and retry eligibility in UploadJob, rather
  than matching translated messages. Confirmed duplicates and permanent
  type/size errors have no Retry action; show the reason. A missing retained file
  offers **Choose file to retry** and revalidates it before enqueue.
  Capture a SHA-256 fingerprint on the first admissible source read, before
  release. Reselection must match that fingerprint; matching filename/size alone
  is insufficient. Different bytes start a new upload, never reuse the old
  result's prepared metadata, saved ID or membership intent. Legacy summaries
  without a fingerprint require a new upload rather than pretending identity.
  Results lacking both a retained source and a fingerprint direct users to a
  new upload rather than offering unverifiable reselection. Successful Finish
  dismisses the results and releases their sources entirely.
- Retry reuses the same review item identity and immutable collection snapshot,
  appends one explicit attempt to global FIFO, and shows queued/running state in
  the Failed row and right pane. Disable that item's Retry while pending; repeated
  clicks cannot schedule duplicate writes. Other files/batches keep running.
- A successful retry moves the selected item into Uploaded without losing
  selection, hydrates its authoritative record and permits editing. Failure
  replaces its diagnostic, leaving Retry available when appropriate.
- Propagate `{ code, phase, httpStatus, retryable, retryNotBefore, savedId,
  outcome }` from pipeline errors into retained results. Known duplicate, type,
  size, validation and authorization failures are not retryable until their
  underlying condition changes. Temporary provider/network/busy errors are
  retryable; missing tags or API configuration show manual-action guidance.
  A generic HTTP 409 is a conflict, not proof of duplicate content. A duplicate
  after an uncertain POST preserves uncertainty and must not acquire deletion
  permission over an unverified existing asset.
- An explicit Retry does not bypass the retained Retry-After deadline or shared
  operation cooldown. Display Waiting and its remaining delay; wait outside the
  network deadline. Cached save retries still pass current studio tag/collection
  checks, using a fresh validated payload when prerequisites changed.
- Unknown save outcomes first reconcile a known ID. Without a known ID, explain
  that a previous save may exist and require an explicit check/retry decision;
  a duplicate response is never proof that this review created an existing asset.
  Never expose deletion for a duplicate as though it were a newly uploaded item.
- Explicit retries update counters/progress, but do not replay the original
  batch-completion notification. Report the individual outcome inline; preserve
  the existing once-per-initial-batch completion notification.

## Deletion

- Gate Mark for deletion by the current schematic delete permission, separately
  from metadata edit permission. Clearly state that this deletes the saved asset
  from the library and all collections, rather than only removing it from review.
- Marking is reversible with Undo and makes the form read-only. Keep the draft
  in case the user undoes the choice. Do not PATCH a record marked for deletion.
  Use the normal secondary button appearance for Mark for deletion and Undo;
  reserve destructive styling for the actual confirmation.
- Finish uses ActionConfirmModal to confirm the deletion count and scope before
  starting the commit. Canceling confirmation leaves every draft and mark intact.
- Send one DELETE per marked asset using the existing endpoint. Handle its bulk
  result contract, committed IDs and warnings; do not rely on a success toast.
  Forget confirmed deletions from personal caches and update collection/library
  summaries through existing mechanisms. Never delete an unconfirmed/duplicate
  result that lacks an authoritative asset owned by this review.
- A lost DELETE response requires reconciliation before claiming deletion. A
  confirmed missing record is resolved as already absent, without claiming this
  review deleted it. A 403/conflict/other failure remains actionable in the item;
  do not remove its result optimistically. Check `succeededIds`, `unknownIds` and
  `outcome`, rather than just HTTP status. Object-shaped image-cleanup warnings
  are readable attention notes after a committed delete, not failed deletions.

## Finish and partial failures

1. Capture the current review revision. Validate every dirty, non-deleted saved
   item before requests begin; select the first invalid item with its field
   errors. Unchanged records and failed uploads need no PATCH.
2. Obtain deletion confirmation when needed. Build an immutable list of pending
   PATCH/DELETE operations; suppress duplicate Finish submissions. Bind
   confirmation to scope, batch ID and draft revision. Close/switch/revision
   change invalidates the confirmation; a late confirm cannot start writes for
   another batch or an old selection of assets.
3. Run requests sequentially in an app-level review coordinator. Metadata PATCH
   uses the existing foreground-priority network gate, so reviewing batch A
   cannot collide with batch B's upload. Do not acquire a gate around a function
   that acquires the same gate internally. Do not hold it during confirmation,
   rendering or waiting for user input.
   Extend `customFetch`'s guarded predicate to schematic DELETE so these requests
   receive the same permit, timeout and immediate scope-abort handling as PATCH.
   A headless coordinator owns signals; modal unmount must not abort commit.
4. Once commit begins, freeze mutation controls for that review snapshot. Keep
   Close enabled: leaving the modal does not cancel or replay accepted writes.
   In-app progress/result access remains available through the navbar. A manual
   retry pending for this batch disables Finish until that attempt settles;
   unrelated batches do not block Finish.
   Allow one active Finish commit globally; a second batch can be inspected and
   drafted, but disable its Finish with a reason until the active commit settles.
   Do not silently queue a mutable second draft. Keep a per-batch progress
   and outcome indicator in UploadsControl even when there are no uploads left.
   Closing/reopening the same review shows that commit instead of starting one.
   Explicit retry is disabled for a committing batch.
5. On each confirmed success, advance that item's baseline, clear only its
   committed dirty/deletion intent, and merge canonical response fields. Preserve
   response warnings, especially partial collection-link failures. Do not replay
   a successful PATCH merely because collection linking needs attention.
6. A definite item failure does not stop independent items. Retain its draft and
   inline error; second Finish submits only unresolved operations. Distinguish
   uncertain writes from definite failures and follow reconciliation below.
7. Complete without pending edits/deletions: close and dismiss that review batch,
   release its retained sources/preparations/drafts/results and remove its navbar
   entry. The navbar control disappears when no other batch remains. Failed or
   unprocessed uploads need not be retried to acknowledge Finish; their saved
   successes stay in Library. Other batches remain available.
   If some edits/deletions fail, keep the review available with a concise outcome;
   focus the first unresolved item when open. Never claim all changes saved.
   An asynchronous completion changes only its captured batch/commit. It may
   close the modal only if that same review is still open at that revision; it
   cannot close a newer batch review or clear newer drafts. Completion while
   closed produces a durable outcome and a single concise notification.
8. Mark affected destinations dirty and reuse interaction-safe workspace refresh.
   Scope/logout invalidation immediately aborts local reads, queued writes,
   renderers and retries and clears drafts/results. Late callbacks cannot modify
   a replacement account. Reload/tab closure loses unsaved session drafts; show
   this limit without adding navigation-blocking prompts.

### Unknown outcomes and draft recovery

- Keep an immutable mutation intent: target ID, expected version, expected
  membership baseline when applicable, desired fields/delta and operation kind.
  An in-flight timeout/disconnect does not prove the server stopped processing.
- Read back using the captured scope. A canonical record satisfying the intent
  resolves as effects observed, without claiming which request applied it. A
  confirmed 404 resolves deletion as already absent. A failed/403 read leaves
  uncertainty; never interpret it as evidence that a write failed or was undone.
- Seeing the old record alone does not authorize a freshly rebased write: the
  original request may still commit. Explicit retry sends only the **same
  guarded intent and original expected version**. The per-asset transaction
  ensures that two copies cannot both apply. A conflict triggers reconciliation,
  not a silent retry with the latest version. Deletions use the same rule.
- Confirmed rejection and confirmed version conflicts unlock explicit Load
  current/Reapply resolution. Unknown items retain their frozen intent until
  resolved; other items and the rest of the app remain usable.
- Provide an explicit Discard unsaved changes action, with confirmation, for
  validation/conflict/permission failures the user elects not to resolve. It
  drops only uncommitted local drafts/marks and never rolls back earlier saves.
  Ordinary Close does not discard. Finish acknowledges results after resolving
  pending changes; there is no separate Dismiss results action. Logout
  invalidation stays immediate and never asks for confirmation.

### Workspace installation and personal views

- Separate invalidation causes: new upload, metadata edit, membership edit and
  delete. `refreshUploadsIfSafe` currently skips personal ranked views because
  new uploads cannot affect them; this exemption is invalid for review edits
  and deletes. Refresh an active Favorites/Frequently Used query after those
  changes, preserving its search, filters and valid page without artificial
  reranking from synthetic retrieval/favorite values.
- For confirmed edits, merge canonical fields into loaded root/detail rows and
  review summaries; for confirmed deletes, remove that ID from loaded rows and
  selection and call the existing personal `forget`. Preserve unrelated personal
  metadata/revisions. Refresh tree/counts and affected membership destinations.
- Use `schematicMembershipWrites.begin()` (or its existing mutation barrier)
  around review mutations, with release in `finally`. Reads started before a
  mutation cannot restore deleted rows, old fields or stale membership. Unknown
  outcomes mark targets uncertain and keep them protected until reconciliation;
  definite rejection installs no optimistic data.
- Safe refresh still defers installation during copy, selection, drag, a dialog
  or focused input. Dirty refresh work remains pending and retries after the
  interaction ends; a user who closes review to copy/drag cannot lose that
  operation to a late background response.

There is no cross-asset transaction or automatic rollback: original uploads and
earlier successful review mutations remain saved if a later operation fails.

## Implementation sequence

1. **Backend contracts and state foundations:** studio-scoped membership reads,
   guarded PATCH/DELETE, canonical versioned responses and capability negotiation.
   Then add separate execution identities, structured failures/retry eligibility,
   stable per-item drafts/baselines, retained-file budget and explicit retry
   command. Add endpoint and queue/coordinator tests before replacing the UI.
2. **Compact selection UI:** replace UploadReview's list/nested EditSchematic
   with grouped navigation, one right-hand form/preview and fixed footer.
   Reuse field controls; extract only small helpers shared with the existing
   editor. Preserve that editor's independent behavior.
3. **Preview lifecycle:** selected-only metadata, memberships and binary reads,
   bounded cache, loading/failure state and disposal. No review-time AI requests.
4. **Explicit retry:** FIFO integration, one attempt per click, duplicate exclusion,
   prepared-cache reuse, fingerprint-checked source reselection, updated cycle
   progress, per-execution refresh and notification deduplication.
5. **Finish/delete coordinator:** guarded metadata PATCH, staged deletion/Undo,
   revision-bound confirmation, durable progress/reopen and partial/unknown
   outcome reconciliation. Extend DELETE's network guard and the personal-view
   refresh/mutation barrier; preserve existing auth and cache mechanisms.
6. **Acceptance and docs:** desktop/mobile/zoom checks, state/commit/browser
   regressions, build, changed-module lint, backend checks and updated overhaul/
   style/background-plan descriptions. Mark implementation only after verification.

## Verification

Meaningful unit/coordinator cases:

- Per-job drafts survive selection, close/reopen, reordering and another batch;
  late hydration cannot overwrite input. Same-user credential changes discard
  them just like logout.
- Only dirty records get PATCH; clearing description saves; Undo restores draft;
  deleted records receive DELETE without PATCH. Version conflicts preserve input.
- Finish double-clicks cannot duplicate writes. Partial success clears only
  committed intents; retrying Finish cannot resend completed deletions/updates.
- Manual retry schedules one attempt and keeps job identity/destination; confirmed
  duplicates never retry. Cached saves avoid another AI call; unconfirmed writes
  reconcile before POST. Notification counts stay correct.
- Failed-file retention respects admission limits, cache eviction, Finish
  and account cleanup. No base64/image bodies enter summaries.
- An old batch's manual retry runs behind already queued work, receives a fresh
  execution identity/cycle, cannot accept a late callback from its initial run,
  respects the original cooldown and cannot repeat the initial completion toast.
- Finish response normalization retains returned versions, canonical names and
  actual memberships. Capability absence cannot silently enable unguarded writes.
- Concurrent metadata/membership changes conflict before any guarded item write;
  retrying a lost response with the same expected version cannot apply twice.
- Unscoped or foreign asset membership reads return no collection metadata.
  Guarded delete compares the version inside the transaction, not in a preflight.
- Description-only edits preserve names containing apostrophes, ampersands,
  existing entities, angle brackets and Unicode without another HTML-escape pass.

Mocked browser acceptance using the real renderer:

1. Two lists, direct selection, Previous/Next boundaries and badges; successful
   retry changes groups without changing selected identity.
2. One visible review preview; no offscreen list renderers or review-time AI
   calls. Selection/close disposes resources; preview failure still permits edits.
3. Edit multiple items, close, navigate and reopen: drafts remain, server receives
   no PATCH until Finish. Finish updates existing IDs and never reuploads them.
4. Finish during a separate background upload: serialized writes, no local busy
   collision, navigation and panel close remain usable.
5. Failed/error view, manual retry, double-click guard, duplicate exclusion,
   rate-limit waiting and explicit file reselect after resource release.
6. Mark deletion, Undo, cancel confirmation, then confirm: no earlier DELETE;
   confirmed deletion removes the saved asset/memberships and personal references.
7. Permission loss, deleted asset, stale version, missing memberships, partial
   collection warnings, lost PATCH/DELETE responses and per-item failure recovery.
8. Short/long names, descriptions, many tags/collections, many results and long
   errors at desktop 1280×720/1440×900, mobile 390×844/360×640, light/dark, 200%
   zoom and keyboard-only input. Header/footer remain reachable; desktop right
   pane fits without scrolling in standard cases; small layouts never clip.
9. Logout/replaced credentials during load, retry, confirmation and Finish: no
   old-scope filenames, drafts, writes or late completion actions survive.
10. Close during Finish, then open a different batch: completion cannot close it,
    discard its drafts or hide the running commit. Dismiss and repeated Finish
    cannot remove or duplicate active work.
11. Edit/delete a reviewed asset while Favorites/Frequently Used is open and a
    stale read is pending: preserve personal metadata, refresh filters/page and
    do not resurrect the old/deleted row. A later explicit upload retry also
    refreshes Library even though its initial completion toast was already sent.
12. Simulate old API capabilities, failed membership-only reads, revoked mutation
    permission, pending confirmation revision changes, conflict/discard actions,
    corrupted replacement files with the same name/size, and cleanup warnings
    after committed deletion. No silent overwrites or unusable draft dead ends.

Run focused queue/review/pipeline tests, current background/batch/metadata browser
regressions, relevant membership/personal suites, production build, focused lint,
backend syntax/tests and whitespace checks. Mocked provider tests establish
request behavior, not live output quality or deployment.

## Exclusions

No new asset inspector, persistent/server-side queue, folder importing, bulk AI
regeneration, cross-tab drafts, atomic multi-asset transaction, file/thumbnail
replacement, automatic deletion of duplicates, or automatic saves on selection.

## Implementation and verification — 2026-12-10

- [UploadReview](../../src/components/uploads/UploadReview.tsx) now owns the
  compact two-pane presentation: Uploaded/Failed lists, selected-only 3D preview,
  editable metadata using the upload-page fields, Previous/Next, explicit retry,
  staged deletion/Undo, collapsible colored groups and a fixed Finish footer. Mobile uses an Items chooser and contained scrolling.
- [Review state/coordinator](../../src/store/upload_review_store.ts) preserves
  drafts across selection/close/navigation, confirms deletions, commits only
  dirty existing IDs, retains partial/uncertain results and prevents stale
  completion from closing another review. Closing a save leaves it running.
- [Queue](../../src/store/upload_queue_store.ts) has separate FIFO work entries,
  monotonic execution attempts, bounded retained sources/preparation cache,
  fingerprint-checked reselection, once-per-initial-batch completion and durable
  navbar access during retry/commit. Confirmed duplicates never retry.
- [Backend review contracts](../../../mc-schematic-manager-server/utils/schematicReview.js)
  provide scoped membership snapshots, version-checked metadata/membership
  transactions, canonical responses and unchanged plain-text name round-tripping.
  DELETE also checks its original version in the locked transaction. Capabilities
  prevent the new client from sending unguarded saves to an older server.
- [Safe workspace refresh](../../src/lib/uploadWorkspaceRefresh.ts) installs
  canonical edits/deletions only after copy/drag/dialog/selection safety, refreshes
  active personal queries for review mutations and preserves personal metadata.
- Production build, changed-module ESLint, backend syntax and whitespace checks
  passed. Existing unrelated lint debt is not claimed resolved.
- Automated checks passed: 46 desktop/mobile review browser checks; existing
  20 batch and 25 background-upload browser checks; selection/copy/drag and
  metadata page/modal/drop browser regressions; review/refresh/queue/network/
  pipeline units; isolated-MongoDB review transaction tests and 35 existing
  authenticated personal-write/deletion tests; backend metadata tests.

The full acceptance list remains the specification, not a claim that every
browser/zoom combination was manually inspected. Automated providers are mocked;
these checks do not assess live AI output or deploy the app. Restart/deploy the
backend before using new-review saves/deletions. No DB migration is required.
Files, results and unsaved review drafts remain session-only.
