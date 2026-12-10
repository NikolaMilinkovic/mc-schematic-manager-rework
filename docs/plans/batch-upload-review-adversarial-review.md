# Batch upload review adversarial review

Reviewed: 2026-12-10.
Target: [Batch upload review plan](batch-upload-review.md) and its
[background-upload foundation](background-batch-uploads.md).

**Original review outcome:** eleven implementation gaps identified. Both plans
were revised before implementation. Findings below preserve the original source
review; implementation follow-up and verification are recorded at the end.

## Findings and required resolutions

### R1 — P1 Manual retry conflicts with queue identity, FIFO and progress

**Evidence:** [queue store](../../src/store/upload_queue_store.ts) selects the
first nonterminal result in its original array, increments `attempt`, compares
callbacks by job ID/attempt, and stops retries at attempt two.
[UploadsControl](../../src/components/uploads/UploadsControl.tsx) derives cycle
totals from batch creation cycles. [UploadQueueHost](../../src/components/uploads/UploadQueueHost.tsx)
marks uploads dirty inside the once-per-batch notification effect.

**Gap:** resetting an old failed job can jump it ahead of existing work, reuse an
old callback identity, display completed-cycle progress while running and skip
refresh because `batch.notified` is already true. Not resetting the attempt count
also makes an explicit retry's semantics depend on prior automatic attempts.

**Plan fix:** separate stable result IDs from FIFO work entries and monotonic
execution IDs. Define initial/manual retry budgets, active-cycle work totals and
per-execution invalidation independently of the initial completion toast.

**Acceptance:** retry an old batch behind a running/new batch; deliver its old
callbacks; assert FIFO, correct progress, one explicit attempt and safe refresh.

### R2 — P1 Versions, canonical responses and rollout are incomplete

**Evidence:** [Schematic type](../../src/store/schematic_store.ts) and
[uploadSummary](../../src/lib/schematicBatchUpload.ts) omit versions. Current
[PATCH](../../../mc-schematic-manager-server/controllers/schematics/methods/updateSchematic.js)
compares the version read during its own request, not a client's earlier review
baseline; its success response has neither saved name nor next version.
[DELETE](../../../mc-schematic-manager-server/utils/schematicBulk.js) has no
expected-version condition. An old API ignores new guard fields entirely.

**Gap:** the plan cannot safely initialize/advance repeated draft baselines,
protect a marked deletion from an intervening edit, or deploy against an older
API without risking an unguarded overwrite.

**Plan fix:** explicit review DTO, guarded request/response shapes, transactional
version checks for both writes, canonical next-version responses and an additive
`review_contract_version` capability. Disable new-review mutations when absent;
deploy serving API processes before enabling the client contract.

**Acceptance:** stale PATCH/DELETE performs no mutation; subsequent edits use the
returned version; unsupported capabilities never cause unguarded writes.

### R3 — P1 Reused membership read is not studio-scoped

**Evidence:** [getSchematicsCurrentCollections](../../../mc-schematic-manager-server/controllers/schematics/methods/getSchematicsCurrentCollections.js)
queries `Collection.find({ schematics: id })` and returns names/IDs without
resolving the authenticated studio or checking asset ownership.

**Gap:** the proposed authoritative baseline can disclose another studio's
collection metadata for a supplied asset ID. A deleted/foreign asset can also
appear to have a valid empty membership baseline.

**Plan fix:** scope the asset and owner collections, return 404 for missing or
foreign assets, and obtain memberships plus schematic version in a single read
snapshot. Test this backend prerequisite directly.

**Acceptance:** foreign/missing/malformed IDs yield no collection metadata;
valid reads return only the authenticated studio's memberships and version.

### R4 — P1 Membership preflight leaves a write race and partial save

**Evidence:** [updateSchematic](../../../mc-schematic-manager-server/controllers/schematics/methods/updateSchematic.js)
commits metadata first, then [linkCollections](../../../mc-schematic-manager-server/utils/schematicWrites.js)
uses separate transactions per collection. Membership changes do not advance the
schematic metadata version.

**Gap:** “fresh read/explicit conflict handling” does not stop membership changes
between the read and Finish. A version-only guard misses them, and metadata can
commit before the intended membership change fails.

**Plan fix:** for guarded review PATCH only, compare expected memberships and
asset version under the existing library lock; apply metadata and explicit
membership delta in one per-asset transaction. Unchanged membership fields are
omitted, so a failed membership read does not block unrelated metadata edits.

**Acceptance:** concurrent membership changes conflict before either write;
name-only changes never clear or rewrite memberships.

### R5 — P1 Read-back alone does not resolve an in-flight unknown write

**Evidence:** [customFetch](../../src/lib/custom_fetch.ts) can time out/abort while
the server continues work; write endpoints already expose uncertain outcomes.

**Gap:** observing the old state immediately after timeout does not prove the
original request failed. Rebasing and sending a new mutation may race that
request or overwrite someone else's intervening change.

**Plan fix:** retain immutable guarded intents. Reconciliation may confirm
desired effects or absence; it must not infer rejection from an old/failed read.
Explicit retry uses the same intent and original expected version. Transactional
guards prevent both copies from applying. Conflict resolution/rebasing requires
a confirmed state and explicit user action.

**Acceptance:** delay the server commit until after read-back; repeated Finish
cannot apply twice or silently advance its version. Independent items continue.

### R6 — P1 Closable Finish has no complete durable lifecycle

**Evidence:** review state is currently modal-owned in
[UploadReview](../../src/components/uploads/UploadReview.tsx); result dismissal
checks only upload terminal status. Navbar Review access is offered only for
terminal upload batches. [customFetch](../../src/lib/custom_fetch.ts) does not
currently guard DELETE with its write permit/deadline/scope-abort behavior.

**Gap:** a future headless Finish can be hidden, dismissed or duplicated while
running. A late completion can close another batch's review. Deletion requests
would also lack the promised common request lifecycle.

**Plan fix:** app-level commit identity/snapshot/progress, one active Finish
coordinator, revision-bound confirmations, unconditional retained review access,
dismiss/retry locks for committing batches and selected-review-aware completion.
Extend the network guard to schematic DELETE; modal close never owns its abort.

**Acceptance:** close during save, open another batch, then complete the old save;
new drafts/modal survive and progress stays reachable. Dismiss/double-clicks do
not clear or duplicate writes; logout aborts old-scope work.

### R7 — P1 Upload-only refresh cannot synchronize review mutations

**Evidence:** [refresh coordinator](../../src/lib/uploadWorkspaceRefresh.ts)
explicitly skips Favorites/Frequently Used because newly uploaded items do not
affect ranked queries. Existing membership-aware stores reject old reads using
[schematicMembershipWrites](../../src/lib/schematicMembershipWrites.ts), which
the proposed review coordinator has not been specified to enter.

**Gap:** edited favorited/retrieved assets stay stale; deleted rows can be restored
by a read started before deletion; membership counts can lag. Generic upload
invalidation is insufficient once review changes existing records.

**Plan fix:** cause-specific invalidation and canonical local merges/removal,
personal `forget` for confirmed deletions, current-query personal-view refresh
and the existing mutation barrier around writes/reconciliation. Preserve
interaction guards and personal ranking metadata.

**Acceptance:** edit/delete while a personal view and stale read are active;
no resurrected rows, lost filters/page state or artificial personal reranking.

### R8 — P2 Failure eligibility/cooldowns are lost at terminal state

**Evidence:** [pipeline](../../src/lib/schematicBatchUpload.ts) throws retry
information but [finishUpload](../../src/store/upload_queue_store.ts) retains
only a message/warnings and drops most structured failure fields. Generic 409
fallback text even suggests duplicate content. The
[metadata handler](../../../mc-schematic-manager-server/controllers/schematics/methods/generateMetadata.js)
collapses all non-busy errors to one public failure code. Stopped jobs retain
prior flags.

**Gap:** an enabled Retry button can repeat permanent errors, forget a provider
wait or bypass the duplicate exclusion. A new manual execution can inherit an
old stop request.

**Plan fix:** retain code/phase/status/eligibility/deadline/outcome/saved ID;
derive actions from these fields. Manual entries reset stop state but preserve
uncertainty and cooldowns. Distinguish conflict, duplicate, temporary failure and
manual-action-required errors.

**Acceptance:** duplicates/permanent-invalid files do not retry; manual Retry
cannot bypass a long Retry-After or inherit an unrelated old stop action.

### R9 — P2 Retention/reselection can leak memory or reuse wrong metadata

**Evidence:** current queue runtime owns Files, cached FormData and controllers;
terminal/stop/dismiss paths assume they may be released. The plan introduces
retained sources/cache and file reselection without a complete identity contract.

**Gap:** retaining every failed source unnecessarily pins duplicate/oversized
files; stop/dismiss paths can strand retained bytes. A different file with the
same name/size can reuse the old item's thumbnail, AI details or uncertain ID.

**Plan fix:** separate retryable retained sources from execution runtime; define
source/cache accounting and all release/eviction paths. Retain a SHA-256 source
fingerprint, require it on reselection and treat different bytes as a new upload.
Bound and abort full preview-body reads, not just response-header waits.

**Acceptance:** cap/eviction/stop/Finish/dismiss/logout release the intended
resources; same-name different bytes cannot reuse an old prepared payload.

### R10 — P2 Conflicted/invalid drafts have no complete recovery path

**Evidence:** the plan preserves drafts on every failure and Close, but leaves
Load current/Reapply/discard behavior, unreadable membership baselines and
cross-batch completion actions underspecified. Existing pickers can expand many
pills beyond a fixed-height form.

**Gap:** permission loss or deletion can strand changes that Finish cannot save;
an indiscriminate reload can erase other drafts. Long errors/fields can defeat
the no-scroll requirement or become hidden.

**Plan fix:** per-item field/load/validation/conflict states, explicit recovery
and discard of only uncommitted changes, batch/revision-bound async actions,
compact picker summaries and full diagnostic details in accessible popovers.
Closing alone preserves drafts; active unknown writes cannot be discarded as
though they had never reached the server.

**Acceptance:** unavailable records and conflicts can be resolved or discarded
without losing other drafts; small/zoomed layouts expose every action and error.

### R11 — P1 Metadata PATCH re-escapes unchanged stored names

**Evidence:** [PATCH route](../../../mc-schematic-manager-server/routers/schematics_router.js)
applies `.escape()` to `schematicName` on every update; upload validation already
escapes it. PATCH always requires/sends the name, even for description-only edits.

**Gap:** reusing the route unchanged can turn an existing entity such as
`&amp;` into `&amp;amp;`, changing an untouched name during review. Trusting the
client's unsaved text for the next baseline also diverges from stored data.

**Plan fix:** validate guarded review names as plain text without another HTML
escape pass, preserve untouched stored text and return canonical saved values.
Keep legacy behavior separate; do not use a broad unrelated data migration.

**Acceptance:** description-only saves and repeated review edits round-trip
apostrophes, ampersands, angle brackets, Unicode and existing entities unchanged.

## Plan consistency and verification

The foundation plan also described Stop as finishing a request instead of a file,
despite its own resolution table, and states a lifetime two-attempt limit and
terminal file release incompatible with explicit review retry. Its body is now
explicit about initial-run limits, full-attempt stop semantics and the review
follow-up's superseding lifecycle rules.

All findings map to the revised review plan's contracts, implementation sequence
and unit/backend/browser acceptance cases. No runtime tests were claimed for
the original documentation-only review.

## Implementation follow-up — 2026-12-10

| Findings | Local implementation |
| --- | --- |
| R1 | [Queue work entries](../../src/store/upload_queue_store.ts) separate execution order/attempt identity from retained results; navbar totals and refresh no longer depend on original batch creation or notification. |
| R2, R4, R11 | [Guarded review API](../../../mc-schematic-manager-server/utils/schematicReview.js) and router capability provide canonical versions, atomic per-item metadata/membership writes, plain-text names and guarded deletion. |
| R3 | Membership reads resolve the authenticated actor/studio and owner collection set in a DB snapshot, rejecting foreign/missing assets. |
| R5, R6 | [App-level review coordinator](../../src/store/upload_review_store.ts) retains immutable guarded intents, resolves uncertain effects, keeps saves alive when closed and prevents stale completion/dismissal. DELETE uses the shared network gate. |
| R7 | [Refresh coordinator](../../src/lib/uploadWorkspaceRefresh.ts) defers canonical installation around interactions, preserves personal data and refreshes active ranked queries after mutations. |
| R8, R9 | Structured failures/cooldowns survive terminal states; private bounded source/cache ownership and source fingerprints support safe explicit retry. |
| R10 | [Review UI](../../src/components/uploads/UploadReview.tsx) provides conflict comparison/reapply, targeted discard, load retries, compact pickers, diagnostic details and responsive navigation. |

See the [plan's verification record](batch-upload-review.md#implementation-and-verification--2026-12-10)
for executed build, lint, unit, browser and isolated DB checks. Implementation is
local; deployment and live-provider assessment are not included.
