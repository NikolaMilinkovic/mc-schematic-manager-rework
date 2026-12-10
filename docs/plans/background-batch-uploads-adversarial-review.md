# Background batch uploads adversarial review

Reviewed: 2026-12-10.
Target: [Background batch uploads implementation plan](background-batch-uploads.md).

**Implementation follow-up (2026-12-10):** all eight findings were incorporated
into the plan and implemented locally. See the plan's resolution table and
verification record. Findings below preserve the original pre-implementation
review; they do not describe outstanding implementation blockers.

**Verdict: revise before implementation.** Three P1 correctness/interaction gaps
and five P2 contract/lifecycle gaps remain. App-level queue ownership, hidden
rendering, explicit cancellation, session-only results, sequential processing,
one retry and persistent review access remain appropriate.

This is a source/specification review, not a runtime failure report for the
proposed feature. No application code changed and no runtime tests ran during
this review. Requirements already stated in the plan are not counted as resolved
where the proposed reuse/integration leaves a concrete conflicting code path.

## 1. P1 Review/edit saves are omitted from the shared operation permit

**Plan:** The foreground coordination section names the batch pipeline,
`useSchematicMetadata` and both manual upload save paths. Review reuses
`EditSchematic` while another batch may still run.

**Evidence:** [EditSchematic](../../src/pages/browse_schematics/components/EditSchematic.tsx)
sends `PATCH /schematics/:id`. The
[schematic router](../../../mc-schematic-manager-server/routers/schematics_router.js)
passes that PATCH through the same `schematicUpload` middleware as upload POSTs.
The [middleware](../../../mc-schematic-manager-server/middleware/schematicUpload.js)
has one process-wide busy slot, including edits without a replacement file.

**Failure:** Batch A finishes; B starts. The user reviews A and saves a description
while B uploads. If only the explicitly named paths use the new permit, the edit
or B receives `503 SCHEMATIC_BUSY`. “Review while work continues” is broken by a
client-created collision, and B may consume its only retry unnecessarily.

**Required revision:** Include `EditSchematic` PATCH in the operation inventory
and permit integration. Enumerate all frontend callers of routes using this
middleware; distinguish external callers that the client cannot coordinate.
Preserve edit drafts while waiting, apply foreground priority, and release the
permit on all response/error/abort paths. Do not hold it while a user reviews.

**Verify:** With B uploading, save metadata and a replacement file from A's
review. Assert serialized calls, a retained draft, one final edit write and no
retry consumed merely by waiting for the local permit.

## 2. P1 Reusing workspace refresh can interrupt the work uploads must not block

**Plan:** Completion/review should integrate existing workspace-refresh helpers.
No refresh timing, installation or interaction policy is assigned.

**Evidence:** [refreshSchematicWorkspace](../../src/lib/schematicBulkActions.ts)
can fetch the active schematic query, collection data, tree and collection
options. [schematic_store.ts](../../src/store/schematic_store.ts) sets
`isLoading: true` when fetching. In
[BrowseSchematics](../../src/pages/browse_schematics/BrowseSchematics.tsx), that
flag replaces the card/row results with `<Loading />`. Previously, batch progress
was modal and prevented the user from interacting during completion refresh.

**Failure:** A batch completes while the user drags a card, waits for a command
copy, navigates pages or has an editor draft open. A naive completion callback
unmounts the source card and can cancel a copy/drag, lose focus or displace the
current viewport. Running this after every file would amplify the interruption.
Removing the upload modal alone does not meet the nonblocking requirement.

**Required revision:** Assign one upload invalidation/refresh owner. Define
which root/current-collection/summary/tree queries become dirty, coalesce writes,
and separate server reads from safe result installation. Preserve visible
results during background refresh, maintain current filters/page/scroll and
respect active drag, selection/dialog targets and edit drafts. Defer installation
when needed without locking the workspace for the duration of a batch. Never
install a previous destination as the currently active collection after navigation.
Keep personal-view rank/order behavior consistent with the existing coordinator.
A refresh failure after a confirmed save is a refresh warning, not an upload
failure or another upload attempt.

**Verify:** Finish uploads during card/row copy, native drag, selection,
confirmation, typing in an editor, page change and route change. No source
unmount/copy cancellation, dropped input, unexpected rerank, lost scroll or
upload replay occurs. Verify one coalesced refresh after a burst and a later
refresh of an inactive dirty destination.

## 3. P1 Unconfirmed saves have no compatible terminal state or count contract

**Plan:** The state machine defines uploaded, failed and canceled terminals.
Navbar progress counts those terminals. The same section correctly forbids
claiming success or confirmed failure for an unreconciled save. Completion
counts and record fields do not provide a fourth outcome.

**Evidence:** [uploadBatchItem](../../src/lib/schematicBatchUpload.ts) can recover
a known uncertain ID, but network loss can leave no ID. The backend's
[upload handler](../../../mc-schematic-manager-server/controllers/schematics/methods/uploadSchematic.js)
may commit before the client receives its response. Existing hash uniqueness
prevents duplicate records; a later duplicate response does not identify which
request originally created one.

**Failure:** The first POST commits but its response is lost; the one retry
reports a duplicate. Marking the job failed contradicts the plan's honesty rule;
leaving it active prevents the queue and progress from finishing. An untyped
warning on an uploaded result falsely inflates the successful upload count.

**Required revision:** Define an explicit terminal `unconfirmed`/needs-attention
outcome, its allowed fields, progress contribution and final notification/review
counts. It must release processing resources and allow later files to run.
Differentiate confirmed save plus membership/refresh warning from an unknown
save outcome. Permit known-ID read reconciliation without exceeding the one
retry budget or silently attaching an unrelated pre-existing asset to this batch.

**Verify:** Lose POST responses with and without known IDs, including a duplicate
on retry and a failed reconciliation GET. The queue terminates once, later files
run, counts add up, and review uses accurate “not confirmed” wording. Confirmed
saves with membership warnings remain saved and do not get reposted.

## 4. P2 Reused retry handling ignores the upload endpoint's busy delay

**Plan:** Respect Retry-After and reuse the existing pipeline. The operation
permit is released in `finally` after a local operation ends.

**Evidence:** [schematicUpload](../../../mc-schematic-manager-server/middleware/schematicUpload.js)
returns `503 SCHEMATIC_BUSY` with `Retry-After: 2`. Its slot deliberately stays
busy if the client disconnects while external work continues.
[schematicBatchUpload.ts](../../src/lib/schematicBatchUpload.ts) currently reads
Retry-After only for metadata errors, applies it only to HTTP 429, clamps that
wait to 60 seconds, and does not carry upload response delays into errors.

**Failure:** A foreground request times out/aborts locally, releasing its permit
while the backend is still busy. A queued batch POST gets 503; a default one-second
retry arrives before the advertised two seconds and exhausts the file's attempts.
The plan's new permit cannot by itself prove server-side work has stopped.

**Required revision:** Specify retry classification for metadata and upload
responses, including 503 busy. Preserve an advertised server retry deadline;
do not shorten it through a fixed fallback/clamp. Define a bounded fallback
when the header is absent/unreadable and how a locally aborted request affects
subsequent admissions. Do not hold a client permit during cooldown or add a third
attempt. Keep the distinction between local waiting, provider rejection and
uncertain write outcome.

**Verify:** Simulate a client abort with a backend slot still occupied, 503 busy
responses, missing headers and a retry deadline longer than 60 seconds using
controlled time. No retry is issued before its deadline; foreground operations
and later files are not stranded behind an abandoned permit.

## 5. P2 Resource limits are enforced after the renderer has already read the file

**Plan:** Release completed Files and retain lightweight summaries, but no input
size admission or concrete summary projection is specified.

**Evidence:** [SchematicRendererInline](../../src/components/schematicRendererInline/SchematicRendererInline.tsx)
reads `fileSnapshot.arrayBuffer()` before submission. The configured file limit
is checked later by [schematicUpload](../../../mc-schematic-manager-server/middleware/schematicUpload.js),
with a default of 10 MiB. Separately,
[getSchematic](../../../mc-schematic-manager-server/controllers/schematics/methods/getSchematic.js)
currently reads the full record without excluding binary `file` data; the batch
helper returns that raw record when recovering a known save ID.

**Failure:** A large or malformed dropped file can allocate and parse a large
buffer twice before the upload limit is reached, potentially freezing the tab
that is supposed to remain usable. Returning full recovered records into retained
batch results also defeats the intended lightweight-result cleanup.

**Required revision:** Define a size/type preflight before any file read,
renderer initialization or AI request, with a documented source for the effective
supported size limit rather than an unexplained frontend constant. Preflight
rejections must be reported per file without aborting other files. Explicitly
project retained results to safe display fields/IDs; never retain binary file
buffers, FormData or large thumbnail data through recovered API records. Bound
live renderer/preparation resources and define what happens if enqueue capacity
is exceeded without silently discarding accepted work.

**Verify:** Queue an over-limit file before a valid file. No file read, renderer
or AI request occurs for the rejected item; the valid one uploads. Recover a
record containing binary file data and verify it is absent from retained state.
Measure cleanup across several large accepted batches, including explicit result
dismissal and session invalidation.

## 6. P2 Session invalidation has no immediate logout/credential trigger

**Plan:** Logout, credential changes and session replacement invalidate the
queue. The records include an epoch and captured credential, but the integration
steps do not identify all invalidation signals.

**Evidence:** [Navbar.handleLogout](../../src/components/navbar/Navbar.tsx) awaits
`requestLogout()` before clearing the account store.
[user_store.ts](../../src/store/user_store.ts) does not increment `sessionEpoch`
for every same-identity `setActiveUser` update. Credentials are read from a cookie
through [auth.ts](../../src/lib/auth.ts), which is not a reactive queue signal.
The foreground [customFetch](../../src/lib/custom_fetch.ts) can also clear persisted
auth and initiate a hard redirect on 401 without synchronously clearing the
in-memory active user.

**Failure:** A user clicks logout while its request is delayed. A coordinator
watching only `sessionEpoch` continues claiming files until logout returns. A
cookie-only credential change can similarly leave a sleeping retry scoped to
stale credentials with no store event to wake/invalidate it.

**Required revision:** Name a synchronous queue invalidation entry point for
logout intent, before awaiting the logout request. Define authoritative scope
checks before claim, permit acquisition, each network write and result/toast
installation. Observe relevant auth/storage events and recheck the captured
credential at async boundaries; do not rely solely on one epoch subscription.
Make old 401 handling and already-rendered toast/review callbacks harmless to a
replacement session. No auth-system rewrite is required, but the bridge points
must be listed in the implementation steps.

**Verify:** Delay logout, replace only the credential, replace a same-user
session, and deliver an old 401 or completion action after replacement. No new
old-scope job starts after invalidation intent, no replacement session is logged
out, and no old filenames/results become visible to it.

## 7. P2 Hidden-tab requirements conflict with the reused wall-clock timers

**Plan:** Defer new capture work while hidden and do not consume retries because
rendering was paused by visibility. Reuse existing timeouts and capture lifecycle.

**Evidence at review time:** `BatchItem` in the former `BatchUploadModal.tsx`
(now removed) had a 150-second whole-attempt timer.
[preview-lifecycle.ts](../../src/components/schematicRendererModal/preview-lifecycle.ts)
uses ordinary timeout races and frame waits; the inline renderer also has
initialization deadlines and animation-frame waits. Defer-at-start alone does
not cover a tab becoming hidden halfway through those waits.

**Failure:** Hide the tab after renderer startup or metadata success but before
capture completes. A visibility-throttled frame loses a wall-clock race, consumes
the first attempt, and may lose the second while the tab remains inactive. The
failure report then attributes a scheduling pause to a bad schematic.

**Required revision:** Specify phase-aware deadlines and a mid-phase visibility
handoff. State whether rendering pauses in place or yields a resumable checkpoint;
it must not require another paid metadata call or consume a retry solely because
visibility changed. Keep HTTP deadlines active for actual in-flight requests,
and avoid holding a network permit while waiting for visibility. Completed HTTP
work must be checkpointed safely before deferring the next render stage.

**Verify:** Hide/show during initialization, frame settling, each AI-view capture,
metadata response, thumbnail capture and retry waiting. Advance controlled wall
time beyond existing deadlines. Resume without false failures, duplicate paid
calls, overlapping workers or leaked permits; genuine HTTP failures still time out.

## 8. P2 Stop-after-current says “file” in the UI but “request” in the contract

**Plan:** Stop after current file is separate from closing progress. The detailed
cancellation section then says to “let an active request finish”. A file can need
several sequential operations after the current request.

**Evidence:** [uploadBatchItem](../../src/lib/schematicBatchUpload.ts) captures AI
views, requests metadata, captures a thumbnail and finally posts the schematic.
Finishing the metadata request is not the same as uploading the current file.

**Failure:** The user stops while metadata generation is active. One reasonable
implementation stops after that HTTP response, reporting the current file as
not processed; another finishes its thumbnail and save. Both can claim to follow
the current prose, but only the latter matches the named action.

**Required revision:** Define the cancellation boundary as the complete active
file attempt, including its remaining preparation/save stages, with no new retry
if it subsequently fails. Pending jobs present at the stop action are canceled;
newly submitted jobs are not. Explicitly define a stop during a retry wait and
preserve the existing diagnostic without counting the item as both failed and
not processed. Session invalidation remains immediate and is a different action.

**Verify:** Stop during rendering, metadata, thumbnail capture, upload and retry
wait. Assert exactly which current file is saved or reported, consistent counters,
no additional automatic retry, and no cancellation of files enqueued afterward.

## Before implementation

Revise the plan to resolve all eight findings and map each to an implementation
step and acceptance check. Keep the review as the original findings record;
record resolutions separately rather than claiming the current code already
implements the background feature. No server job system, persistent queue,
parallel uploads or generalized idempotency redesign is required by this review.
