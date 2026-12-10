# Background batch uploads implementation plan

Updated: 2026-12-10.
Status: implemented locally; build and focused automated checks passed. Deployment
and live-provider acceptance are not included.

**Adversarial review:** [review findings](background-batch-uploads-adversarial-review.md)
identified three P1 and five P2 gaps. All eight resolutions below are implemented.
Verification evidence and remaining operational limits are recorded at the end.

**Implemented follow-up:** [Batch upload review](batch-upload-review.md) replaces
the nested editor with a compact two-pane review and Finish-based commits. Its
failed-file retention, explicit retry, execution identities/FIFO progress,
guarded API, scoped memberships and mutation-aware refresh are now implemented
locally. Its work-entry, file-retention, review-commit and dismissal rules
supersede the initial implementation described below. See that plan's verification
record and [resolved review findings](batch-upload-review-adversarial-review.md).

## Objective and accepted behavior

Let users continue using the application while batch uploads run. Closing upload
progress must hide the interface without stopping processing. Navigation between
Library, collections, Upload, settings and asset previews must preserve the queue.

Accepted decisions:

- Process files sequentially and automatically save valid results.
- Retry each failed file once. After its second failure, record the reason and
  continue. Preserve every successful save.
- Reuse generated details and thumbnail data when retrying a failed save.
- Do not show a 3D preview during batch processing. Rendering needed for AI views
  and thumbnails remains an internal operation.
- Start batches without automatically opening a progress or review window.
- Show persistent navbar progress; users can open and close progress themselves.
- Notify once when a batch finishes, with a Review uploads action. Results remain
  accessible after the notification disappears.
- Review/edit is available after saving, using the existing schematic editor.
- Support additional batches while processing. Snapshot each batch's destination
  collections when it is submitted; subsequent navigation cannot change them.
- Stop after current file is explicit and separate from closing progress.
- Queue execution and results are scoped to the current authenticated session.
- Reloading or closing the app stops unfinished work. No persisted/server-side
  queue or execution after tab closure is included in this phase.

Single-file manual upload remains a review-before-save workflow. It must remain
usable while a batch runs; it does not silently become an automatic batch upload.

## Starting implementation and constraints (historical)

| Existing code | Current behavior / consequence |
| --- | --- |
| Former `BatchUploadModal.tsx` (removed) | Owned queue position, retries, worker lifetime, visible renderer, completion notification and review. Its busy `AppModal` blocked dismissal; route unmount destroyed the work. Replaced by the app-level queue host. |
| [schematicBatchUpload.ts](../../src/lib/schematicBatchUpload.ts) | Generates metadata, captures thumbnails and submits files. Reuses prepared upload bodies on save retries and checks known uncertain-save IDs before another write. Reuse this pipeline. |
| [LibraryFileDrop.tsx](../../src/pages/library/LibraryFileDrop.tsx) | Creates a route-local batch modal and captures the current collection. It must enqueue work instead of owning execution. |
| [UploadSchematic.tsx](../../src/pages/upload_schematics/UploadSchematic.tsx), [CreateSchematicModal.tsx](../../src/pages/collections/components/collection_details/CreateSchematicModal.tsx) | Multi-selection/drop opens a local batch modal. Single-file forms have their own metadata and save requests. |
| [App.tsx](../../src/App.tsx), [main.tsx](../../src/main.tsx) | Provide the stable application shell and route boundaries. The runner must be above both normal routes and the asset-preview route overlay. |
| [Navbar.tsx](../../src/components/navbar/Navbar.tsx), [navbar.scss](../../src/components/navbar/navbar.scss) | Right-side actions contain notifications, profile and mobile menu. Main navigation/profile are hidden below 960px. |
| [SchematicRendererInline.tsx](../../src/components/schematicRendererInline/SchematicRendererInline.tsx), [capture-preview-views.ts](../../src/components/schematicRendererInline/capture-preview-views.ts) | Existing renderer/capture lifecycle; AI views have a 512px maximum edge. Renderer initialization needs a real, nonzero canvas size. |
| [usePersonalWorkspace.ts](../../src/pages/library/usePersonalWorkspace.ts), [LibraryFileDrop.tsx](../../src/pages/library/LibraryFileDrop.tsx) | Library interactions inspect `[role="dialog"]`. A passive progress panel must not accidentally acquire the same blocking behavior. |
| [popupMessage.ts](../../src/lib/popupMessage.ts) | String-only notification helper. A completion notification with an action needs a focused React Toastify integration. |
| [generateMetadata.js](../../../mc-schematic-manager-server/controllers/schematics/methods/generateMetadata.js), [schematicUpload.js](../../../mc-schematic-manager-server/middleware/schematicUpload.js) | Backend generation/upload concurrency limits still apply. Additional foreground uploads must coordinate with the background runner. |

Follow [STYLE_REFERENCE.md](../STYLE_REFERENCE.md) and the
[modal guide](../styles/MODALS.md). Preserve all unrelated local changes.

## UI placement and behavior

### Navbar

Add an upload control immediately **left of the notification bell** in
`navbar-modern__actions`.

| State | Desktop | Mobile | Action |
| --- | --- | --- | --- |
| Active or waiting | Upload icon, `Uploads 4/12`, thin progress bar | Upload icon, compact count and progress ring | Open progress panel |
| Finished, unreviewed results | Check icon and `Review uploads`; amber badge when files failed or outcomes need attention | Check/upload icon and result badge | Open the oldest pending review modal directly |
| Nothing queued and no retained results | Hidden | Hidden | None |

Keep the mobile control outside the hamburger menu and visible on all
authenticated routes. Match existing control heights, colors and focus styles.
Use a meaningful accessible label, for example “Uploads: 4 of 12 finished”.
Do not place uploads inside the existing sample notification list or depend on
its unread counter. No notification-system overhaul is needed.

The navbar count and progress describe the current queue cycle: a cycle starts
when files are enqueued into an idle queue. New batches added during that cycle
increase its total. Explain the updated total in the open panel; the percentage
may decrease when new work arrives. Retries do not add files to the denominator.
The progress bar counts terminal files (uploaded, failed or canceled); show each
category separately so 100% never implies all files uploaded successfully.

When a new cycle starts, retain undismissed results from earlier batches in the
results view. Do not mix old completed batches into the new cycle's progress.

### Nonblocking progress panel

While upload work is active, clicking the navbar control opens a compact,
anchored panel containing:

- Overall count and progress bar.
- Current filename, stage, attempt and any retry wait.
- Per-batch destination and uploaded/failed/not-processed counts.
- A Stop after current file action and access to completed batch results.
- A short explanation that uploads run while this app stays open.

Use a nonmodal popover/region, not a modal or drawer with a blocking overlay.
It must not lock body scrolling, trap focus, make the workspace inert, or match
Library's blocking `[role="dialog"]` checks. Use an appropriately labeled region
and correct expanded/control relationships on its trigger. Escape, outside click
and its close button hide only the panel. Normal navigation remains available.

Do not focus or open this panel automatically when files are added or completed.
Provide a short queued confirmation when accepting another batch.

### Completion and review

Notify once per finished batch, including a partially failed or stopped batch.
Show counts plus an explicit **Review uploads** button. Make the action usable
with keyboard and touch. Use warning styling when failures or uncertain outcomes
exist. Dismissing/expiring the toast must not dismiss results or mark them reviewed.
Use a stable batch ID to deduplicate notifications and resolve their actions.
Use a short heading and aligned label/count cells, omit empty failure categories,
and keep the action on its own row. Avoid a single wrapping sentence of counts.
When uploads finish, the progress popover closes; navbar clicks then open review
directly. Successful Finish acknowledges/removes that batch, and removes the
navbar control if no other active/unreviewed batch remains.

The navbar remains the durable way back to undismissed results. Its result view
lists retained batches when there is more than one. A review window shows:

- Original filenames, saved names, descriptions and tags.
- Saved items with Review / edit actions.
- Failed filenames and readable reasons, including exhausted retries.
- Membership warnings and explicitly unconfirmed save outcomes.
- Counts of files canceled before processing.

The initial implementation reuses `EditSchematic`; load authoritative saved records by ID and honor current
permissions. A user-opened review/editor may retain the existing modal form
behavior. Closing review never affects the runner. Only an actual edit save can
lock its own editor while saving; background work cannot lock review or Library.
Deleted/unavailable records show an item-specific error without losing the
other results. Explicitly dismissing a completed batch releases its summaries;
merely closing review preserves them. Never dismiss active work through this path.

The two-pane review replaces the nested editor with drafts and guarded
Finish commits. It must keep results accessible while an explicit retry or Finish
is active, prevent dismissal of pending mutations and preserve app-level commit
progress when closed. Completion of one batch must not replace another review.

## Architecture and state ownership

### One session-scoped coordinator

Introduce an in-memory upload store/coordinator and a single app-level host.
Proposed files: `src/store/upload_queue_store.ts` and
`src/components/uploads/UploadQueueHost.tsx`.

Mount the host once in the stable app shell, above route-specific content and
independent of navbar/progress/review visibility. It must not be mounted once per
route or once per open panel. The host owns worker lifecycle; presentation reads
state and issues commands. Closing any presentation surface cannot unmount the
active worker or abort its controller.

Use existing Zustand conventions without persistence middleware. Separate
lightweight display records from runtime objects such as File, FormData,
AbortController, timer and renderer references. Never put those objects in
localStorage or the persisted account store.

Suggested records:

| Record | Fields / responsibility |
| --- | --- |
| Session scope | Actor identity, studio/owner identity where available, session epoch and captured credential; no UI exposure of credentials |
| Batch | Stable ID, cycle ID, immutable destination collection IDs/names, ordered job IDs, completion/notified/dismissed state |
| Job | Stable ID, original filename, File reference while needed, batch ID, status/stage, attempt count, retry deadline, saved asset ID, warnings and result/error |
| Runtime | One claimed active job, per-attempt generation ID/controller, prepared retry payload, timers and renderer lease |

Destination display labels may become stale after a rename; IDs remain the
assignment authority. Backend access checks still decide whether a destination
is valid at save time. Do not silently substitute the collection currently open.

### Scheduler and retry invariants

Exactly one batch job is processed globally at a time, across all batches.
New batches append in FIFO order. Closing/reopening UI, re-rendering, React effect
restarts and route changes cannot start duplicate attempts.

Represent transitions explicitly:

`queued → preparing → generating → capturing → uploading → uploaded`

A first failure can enter `waiting-to-retry` and then its second attempt. A
second failure becomes `failed`; untouched work stopped by the user becomes
`canceled`/not processed. An unreconciled save must retain an explicit
unconfirmed-outcome warning rather than falsely reporting a confirmed failure
or success. An initial file run makes at most two processing attempts total, not
two retries per stage. The review upgrade may later append an explicitly requested
one-attempt run for that result, using a new execution identity and FIFO position.
Preserve the existing prepared-body cache so a save retry does not
repeat successful AI generation or thumbnail capture.

Atomically claim jobs before starting asynchronous work. Tag every callback with
session, job and attempt generations; late callbacks cannot complete the wrong
job, release another attempt's resources or emit duplicate notifications.

Reuse `uploadBatchItem` and its known-ID reconciliation. Preserve existing
backend hash uniqueness. If a response is lost and no ID is available, do not
assume a duplicate response proves this batch created the asset. Report the
uncertainty clearly without creating a third attempt or an idempotency-system
refactor. Preserve membership warnings even when a save itself succeeded.

Respect Retry-After and existing timeout bounds. Retry waits are not failures
and do not advance progress. Batch failures never roll back successful saves or
stop unrelated later jobs. Missing valid tags or unusable AI output cannot bypass
existing backend validation.

### Foreground upload coordination

Moving the batch runner outside the modal permits foreground single-file
metadata generation and uploads at the same time. Prevent collisions introduced
by our own client rather than leaving users with “generation busy” errors.

Add a shared, abortable operation permit for upload/generation network calls,
used by the batch pipeline, `useSchematicMetadata`, and both manual save paths.
Hold it only around the relevant network operation, not around an entire file,
user review or retry delay. Release it in `finally`. Give an already waiting
foreground operation the next permit before another background operation.
Display a local waiting status without disabling the rest of the application.
Waiting for this permit does not consume an attempt or its network timeout.

Do not introduce nested permit acquisition or allow a stale session to retain a
permit. Backend limits remain necessary for requests from other tabs/clients;
handle their busy responses through the existing bounded retry policy.

### Hidden rendering

Reuse the renderer/capture pipeline through an app-level internal worker. Mount
at most one batch renderer, with explicit nonzero dimensions, outside visible
layout, hidden from accessibility and keyboard/pointer interaction. Do not use
`display: none`, a zero-sized canvas or the HTML `hidden` attribute: initialization
and capture currently depend on a measurable canvas.

Keep the three AI views at a maximum 512px edge. Capture the batch thumbnail from
the automatically framed asset; do not depend on a user manipulating a preview.
Preserve single-file and saved-asset interactive previews.

A prepared save retry or known-ID reconciliation should not initialize another
renderer when it needs no new capture. Dispose the current renderer on terminal
completion, cancellation or session invalidation, and before rendering another
job. In the initial implementation, release completed File references, prepared
bodies and temporary images; retain only lightweight review metadata and saved
IDs. The implemented review upgrade instead retains eligible failed/canceled sources
within explicit budgets until Finish/dismissal, with separate runtime ownership.
It still releases successful, duplicate and permanently invalid sources.

“Background” here means independent of route/panel visibility, not a service
running outside the tab. Browsers may throttle rendering in inactive tabs. Defer
new render/capture work while the document is hidden, let in-flight HTTP settle,
and resume when visible. Do not consume retries just because a render was paused
by tab visibility. Keep ordinary network failure/timeouts bounded.

## Closing, cancellation and session lifetime

- Closing progress/review or navigating within the app does not stop uploads.
- Stop after current file cancels pending jobs present when the action is taken.
  Finish the entire active file attempt, including remaining preparation and
  save stages; do not start another automatic retry for that work entry.
  If waiting to retry with no request active, stop it immediately and preserve its
  latest diagnostic in the final report.
- Files submitted after that stop action form new work; do not let a stale stop
  flag silently cancel them. Resume scheduling once the old active job settles.
- Logout, actor/studio/credential changes and same-user session replacement
  invalidate the old scope. Abort pending client work and release permits,
  timers, File references, renderers, toasts and review data. Old callbacks may
  never upload into or display results in the replacement session.
- Aborting a browser request cannot prove the server did not commit. Retain the
  distinction in any same-session cancellation result that can still be shown.
- Reload/tab closure drops the in-memory queue and unfinished results. Do not
  block normal SPA navigation, add router leave confirmations, persist file
  content, or claim unfinished work will resume after reopening the app.

## Integration and implementation sequence

1. **Extract queue state and lifecycle.** Move scheduling/retries/results out of
   `BatchUploadModal`. Add stable IDs, atomic claims, scoped callbacks, resource
   cleanup and cancellation commands. Keep UI state independent of execution.
2. **Mount the app-level host.** Provide hidden rendering with a measurable
   canvas, bounded captures, visibility handling and preparation reuse.
   Introduce the shared foreground/background operation permit.
3. **Convert all batch entry points.** Library/collection drops and multi-file
   selection/drop in Upload/Create modal enqueue immutable file/destination
   snapshots. Remove route-local batch runners and modal guards that prevent
   accepting additional batches. Close the originating batch form after enqueue;
   retain existing single-file manual review behavior.
4. **Add navbar progress.** Desktop control before the bell; mobile icon/count/
   ring outside the hamburger; nonmodal progress panel; explicit stop action.
   Match existing styles and preserve Library interaction availability.
5. **Add durable session results and completion actions.** Notify once per batch,
   retain results after toast dismissal, reopen specific batch review by ID and
   integrate authoritative record loading plus existing editing/refresh helpers.
6. **Remove old blocking ownership and verify.** Delete obsolete modal-local
   controllers/timers/preview rendering. Update tests and the overhaul/style
   documentation around final behavior, not the abandoned modal implementation.

Changes are primarily frontend and reuse existing upload, metadata,
schematic read/edit and workspace-refresh APIs. The backend adds authenticated
`GET /schematics/upload-capabilities` and excludes file/FAWE bodies from metadata
reads. Retry-After is exposed through CORS by the preceding batch change.
Restart the API to activate these changes. No DB migration or server job system
is required.

## Verification and acceptance gates

Unit/coordinator checks:

- Global FIFO across batches, one claimed job, at most two attempts, no duplicate
  claims after remount/effect replay, cached save retries and retry waits.
- Completion emitted once per batch, durable result lookup by batch ID, explicit
  dismissal and cleanup without discarding active or other batches.
- Scope replacement during every stage and retry wait; late responses, permits
  and timers cannot mutate or restart the replacement queue.
- Stop during preparation, generation, upload and retry waiting; later enqueue
  is not affected by the previous stop. Known/unknown commit outcomes stay honest.
- Foreground permit fairness, abort while waiting, exception cleanup, and no
  attempt consumed by waiting for our own local operation permit.

Mocked desktop/mobile browser checks:

1. Start a collection batch, navigate through Library, another collection,
   Upload, settings and asset previews; original destination and single execution
   are preserved. No progress/review panel opens automatically.
2. Confirm no batch preview is visible, while real hidden rendering produces
   valid thumbnails and three distinct bounded AI views. Verify resource cleanup
   and that high-DPI/mobile layouts cannot change the AI image budget.
3. Open/close progress through button, Escape and outside click. Continue
   scrolling, selecting, favoriting, copying, dragging and using navigation;
   progress must not trigger Library dialog locks.
4. Submit another batch with a different destination while one runs. Assert FIFO,
   no overlapping batch processing, correct per-batch payloads and updated totals.
5. Run a manual single-file upload/AI request during a batch. Assert serialized
   calls, foreground access to the next permit, preserved manual drafts and no
   artificial failure/retry caused by local competition.
6. Exercise transient and permanent render/generation/save failures, unknown
   responses and rate-limit waits. Later files still run; successful saves stay;
   cached save retries do not make extra AI calls.
7. Close progress before completion. Assert one actionable completion toast,
   correct counts and reopening of the right retained batch. Dismiss/expire the
   toast, navigate away/back and reopen review from the navbar. Test additional
   batches finishing while review is open without stealing focus.
8. Review/edit a saved item; handle deletion, permission changes and failed edit
   saves without losing other results. Closing review leaves active uploads alone.
9. Stop after current, test new enqueue after stopping, and simulate logout/
   session replacement with delayed responses. No old file or result leaks.
10. Exercise visibility pause/resume and reload behavior. Nothing falsely
    promises persistence or automatically replays unfinished files after reload.

Run focused queue/pipeline tests, existing batch/drop and metadata browser suites,
Library selection/drag/personal regressions, production build, changed-module
lint and whitespace checks. Record baseline lint debt separately. Use mocked
provider responses for automated checks; they do not establish live-provider
quality or account-limit behavior. Explicitly test real canvas sizing/capture
through the browser rather than replacing all rendering with stubs.

## Scope exclusions

No service worker/server worker, persisted queue, cross-tab queue ownership,
folder import, parallel batch uploads, user-controlled queue reordering, new asset
inspector, analytics or general notification redesign. Do not automatically
upload partially invalid data, invent fallback tags or silently change collection
membership to make a file pass validation.

This initial phase's terminal-file release and nested editing are not constraints
on the accepted two-pane review follow-up. That plan explicitly adds guarded
review mutations and manual retry scheduling; it does not add persisted jobs or
general upload idempotency infrastructure.

## Adversarial-review resolutions — 2026-12-10

| Finding | Required implementation decision | Acceptance |
| --- | --- | --- |
| 1. Foreground edits | Serialize metadata POST, upload POST/upload-fawe and schematic PATCH through one foreground-priority network gate in `customFetch`. Wait outside network deadlines; never hold the gate during review/render/retry delay. | Edit a completed item during another batch; no local busy collision, preserved draft. |
| 2. Workspace refresh | One coalesced upload refresh owner. Background list/detail reads preserve existing rows/loading flags. Installation rechecks route/query and interaction safety (copy, drag, selection, dialogs, focused inputs). Dirty destinations refresh on later normal navigation. Never replay uploads on read failure. | Completion cannot unmount a dragged/copied item or overwrite navigation/editor state. |
| 3. Unconfirmed saves | Add terminal `unconfirmed` with its own count and warning badge. Known IDs are reconciled before retry; unknown network outcomes are never inferred successful from a duplicate. Terminal outcomes all release runtime resources. | Lost response and duplicate retry terminate once, with honest totals and continued processing. |
| 4. Busy delays | Parse Retry-After seconds/date on metadata and upload 429/503; never shorten advertised waits. Missing busy header uses a conservative delay. Local abort imposes an admission cooldown because server work can continue. No third attempt. | Controlled deadlines and abort tests prove no premature retries. |
| 5. Resources | Read effective max-file bytes from an authenticated upload-capabilities endpoint, with a conservative 10 MiB fallback for older APIs. Check type/size before renderer or file reads. Admission capped at 200 unfinished files / 256 MiB; reject a new batch atomically if full. Project retained records to explicit display fields and IDs, exclude binary/image payloads, release prepared bodies and Files on terminal states. | Oversize and capacity tests allocate no renderer; recovered binary data is not retained. |
| 6. Scope | Invalidate synchronously on logout intent and current-session 401, before redirect/awaited logout. Capture actor/epoch/credential, compare before every claim/network operation/result/action, and observe store, focus/storage and periodic credential checks. Cleanup old toasts/requests/permits/results. | Delayed logout, cookie replacement and old responses cannot start work or expose results in a new scope. |
| 7. Visibility | Pause render deadlines while hidden, checkpoint at visibility boundaries, and defer capture phases until visible. Actual in-flight network deadlines remain wall-clock; permit waits do not consume them. Cached retries/reconciliation bypass rendering. | Mid-render hide/show does not spend attempts or repeat paid generation. |
| 8. Stop semantics | Finish the entire current attempt through save, not just its current HTTP request; suppress its next retry. Cancel only pending IDs present at stop. A job in retry wait stops immediately with its diagnostic retained as not processed. New enqueue is unaffected by prior stop. | Stop during metadata still allows current save; new batches survive the previous stop. |

## Implementation and verification — 2026-12-10

- App-level [queue store](../../src/store/upload_queue_store.ts) and
  [host](../../src/components/uploads/UploadQueueHost.tsx) replace route-local
  batch ownership. Files execute sequentially with one retry; terminal jobs
  release runtime files and prepared bodies. Queue admission is bounded.
- [Navbar control](../../src/components/uploads/UploadsControl.tsx) shows progress
  before the bell, including on mobile. Its closable nonmodal panel leaves the
  workspace usable. Completion actions and retained results open
  [review/edit](../../src/components/uploads/UploadReview.tsx) only on user action.
- [Network gate](../../src/lib/schematicOperationGate.ts) covers generation,
  upload and edit requests with foreground priority and per-operation cooldowns.
  [Refresh coordinator](../../src/lib/uploadWorkspaceRefresh.ts) preserves rows
  while copy, selection, drag or editing is active. Session invalidation aborts
  requests and discards old results immediately.
- Production build and focused queue/integration lint passed. The Upload page
  retains its pre-existing `react-hooks/set-state-in-effect` finding, confirmed
  against HEAD. Backend router/controller syntax and whitespace checks passed.
- Queue/network, batch pipeline, personal/retrieval and preview unit suites
  passed, including stalled response bodies, Retry-After dates/long delays,
  silent refresh installation guards and hidden-tab render deadlines.
- Mocked browser suites passed: 25 background-upload checks, 20 batch checks,
  existing selection/copy/drag regressions, and page/modal/global-drop AI metadata
  regressions. Browser tests use the real renderer/canvas with mocked providers.

The full acceptance checklist above remains the specification; these automated
checks do not establish live-provider quality, cross-browser production behavior
or deployment. Queues are session-only and stop on reload/tab closure. An older
API uses a conservative 10 MiB file limit until its capabilities route is active.
