# Favorites and Frequently Used — adversarial review

Reviewed: 2026-12-07. Scope: [implementation plan](favorites-and-frequently-used.md), current frontend and sibling backend, including uncommitted work. This is a static plan/code review, not evidence that unimplemented features fail at runtime.

**Original verdict: revise before implementation.** The initial plan had two P1 gaps and five P2 gaps. Product choices remain personal views, lifetime ranking and visible stars.

**Resolution status (2026-12-07): addressed in the revised plan.** The original findings below are retained as review history. The resolution matrix records concrete decisions; implementation and acceptance tests are still pending.

## 1. P1 Successful-copy tracking needs an independent lifetime and credential contract

**Plan:** Count after the clipboard promise resolves, keep copy successful when tracking fails, continue tracking across route changes, and never attribute a delayed acknowledgment to another account.

**Evidence:** The shared [copy helper](../../src/pages/browse_schematics/components/methods/schematic-card-methods.ts#L45) checks route/selection cancellation immediately after `clipboard.writeText`. Both [card](../../src/pages/browse_schematics/components/SchematicCard.tsx) and [row](../../src/pages/browse_schematics/components/SchematicRow.tsx#L162) callers invalidate their controllers/generations. [customFetch](../../src/lib/custom_fetch.ts#L47) reads the token cookie at request invocation and unconditionally clears persisted auth and redirects on any 401, before the caller can discard an obsolete response.

**Failure scenarios:**

- Copy succeeds; navigation aborts the visual action; acknowledgment placed after the existing `isCurrent()` check never runs.
- Tracking is awaited inside the copy helper or its existing catch: slow tracking holds row actions busy, or a tracking error reports a failed copy despite a populated clipboard.
- Account A's tracking request is in flight when the user signs into B. A delayed 401 uses the global fetch helper's side effects and logs B out, even if the caller later ignores the result.

**Required revision:** Separate copy completion, visual feedback and best-effort tracking. Define a captured actor/studio/session epoch plus credential snapshot for acknowledgment and its one bounded retry. Use independent timeout/cancellation from route-bound copy controllers. Stop retries on account/session change. Tracking responses must have no global auth mutation/redirect side effects; obsolete responses must neither mutate stores nor show feedback in the next account. Specify dispatch and completion behavior without holding row/card copy controls busy. No new durable queue is needed.

**Verify:** Deferred clipboard success followed by route/selection change; tracking timeout after copy; A's delayed 401 arriving after B signs in; same actor logging out/back in with a new session; permissions revoked during acknowledgment. Clipboard success must remain success, with no cross-account UI/auth effects.

## 2. P1 Receipt freshness, replay expiry and deployment are not concrete enough

**Plan:** A server-issued receipt arrives on the FAWE GET; acknowledgments deduplicate it; expired receipts cannot be replayed after TTL cleanup. Signing/config integration is left until implementation.

**Evidence:** [getSchematicFAWEString](../../../mc-schematic-manager-server/controllers/schematics/methods/getSchematicFAWEString.js#L5) returns text without explicit private/no-store cache headers. [customFetch](../../src/lib/custom_fetch.ts#L59) does not specify a cache policy. Backend [CORS options](../../../mc-schematic-manager-server/app.js#L20) expose no receipt header. The Express session secret in that same file is generated at process startup; it is not a stable signing key shared across replicas/restarts.

**Failure scenarios:**

- Two deliberate copies reuse a cached body and receipt; deduplication counts them as one.
- Replica B cannot validate replica A's receipt, or a restart invalidates every pending acknowledgment.
- A receipt's deduplication record expires while the receipt is still accepted; replay increments again.
- Missing unique indexes permit double increments during rollout, although tests on an indexed development DB pass.

**Required revision:** Choose the receipt protocol before coding: fresh nonce for each successful, nonempty command response; actor kind/ID, studio, asset, purpose and server expiry bound to it; explicit private/no-store response headers and client cache bypass. Set a concrete lifetime/retry budget and retention beyond the entire acceptance window; expiry validation is independent of TTL cleanup timing. Select either a dedicated stable shared signing configuration with rotation behavior or a server-stored receipt design; do not reuse the process-random session secret. Expose the exact header through CORS and handle a missing receipt from an older API without breaking copying. Gate personal writes on verified unique indexes and receipt support; document backend-first rollout and rollback behavior.

**Verify:** Two successive GET/copy operations with browser caching enabled yield distinct receipts and two counts; replay/parallel retry yields one count; expired/tampered/wrong-actor/wrong-asset receipts fail. Cover restart/replica validation, TTL cleanup delay, missing indexes, missing header and mixed frontend/backend versions.

## 3. P2 Transactional cleanup is promised without a shared write that serializes deletion

**Plan:** Personal writes avoid studio-wide serialization, validate live assets, and remove personal state through deletion paths. Ordering is deferred to implementation.

**Evidence:** [deleteSchematics](../../../mc-schematic-manager-server/utils/schematicBulk.js#L165) acquires the owner-level [library guard](../../../mc-schematic-manager-server/utils/libraryGuard.js), then removes assets and memberships in a transaction. New personal writers would neither acquire that guard nor necessarily write the Schematic document. Existing [transaction helper](../../../mc-schematic-manager-server/utils/studioTags.js#L144) uses snapshot reads. [StudioUser deletion](../../../mc-schematic-manager-server/routes/api/removeStudioUser.js#L6) is a separate, nontransactional workflow.

**Failure:** Personal transaction reads a live asset; deletion commits and cleans its personal rows; the personal transaction inserts a new row after cleanup. Reading asset existence in a transaction does not by itself establish the shared write conflict used by the library guard. Actor deletion has the corresponding race. Read-side joins hide the orphan, but do not meet the plan's cleanup promise.

**Required revision:** Select and document a single lifecycle protocol, including lock acquisition order for all affected writers. If strict cleanup is required, deletion and personal upserts must contend on a shared guard at an appropriate scope and revalidate liveness within that protocol. Do not introduce silent shared schematic timestamp/edit-version changes just to obtain a lock. If bounded hidden orphan retention is deliberately chosen instead, explicitly weaken the guarantee and define cleanup/reconciliation; do not claim strict cleanup from snapshot reads. Enumerate mounted account/studio deletion paths and their integration. Receipt records must follow the same visibility/expiry policy.

**Verify:** Pause first favorite/retrieval upserts after asset/account reads, delete the target, resume, and inspect stored records as well as visible lists. Exercise existing single/bulk deletion and first personal writes; check for deadlocks and unwanted shared asset-version changes.

## 4. P2 List hydration can overwrite a newly confirmed favorite

**Plan:** Apply latest mutation responses for the actor/studio and share favorite state across listing stores.

**Evidence:** [schematic_store.ts](../../src/store/schematic_store.ts) uses a request counter for competing list reads, then installs the whole response. Favorite mutations have no planned revision or read-invalidation contract. Collection lists live separately in [collections_store.ts](../../src/store/collections_store.ts). The plan also says only the pending star should be disabled.

**Failure:** Start a list read returning unfavorited; confirm a favorite PUT; the old list read finishes and reinstalls the unfilled star. A stale Favorites response can also reinsert a just-unfavorited item. Per-mutation request ordering does not order reads against writes. Changing a favorite during a frozen selection dialog can remove its target while the old action remains ready to submit.

**Required revision:** Specify one authoritative personal-state owner and a mutation/read generation or server-revision rule spanning both listing stores. Mutations must invalidate stale query installation as well as stale icon state. Define how removed Favorites rows interact with selection, pending bulk dialogs, in-flight deletes and pagination; either disable conflicting star actions or explicitly reconcile frozen targets. Do not replace unrelated metadata with stale personal responses.

**Verify:** Delayed reads before/after favorite writes in Library, a collection and Favorites; last item on page; off-page selection; pending delete/membership dialogs; simultaneous edits and favorite writes. A confirmed star must not flip back because an older read arrived.

## 5. P2 Query design leaves privacy, payload size and performance to inference

**Plan:** Filter and join before sorting/count/pagination; choose indexes later based on actual pipelines.

**Evidence:** The current [list query](../../../mc-schematic-manager-server/controllers/schematics/methods/getAllSchematics.js#L24) has separate result/count queries and explicitly excludes `file`/`fawe_string`. Its collection filter loads IDs without a studio condition, although the final Schematic query is studio-scoped. These details cannot be copied blindly into a new personal join/aggregation.

**Failure risks:** Joining personal rows only on schematic ID exposes another actor's star/count. Loading all favorite IDs into the app for an `$in` query scales with the user's complete library. A new aggregation can accidentally carry file buffers or FAWE URLs through joins/results; filtering unavailable assets after pagination yields holes and incorrect totals. Unknown `view` values silently falling back to Library can display the wrong screen as valid results.

**Required revision:** Specify query shape, projections and indexes before implementation. Scope personal lookups by the complete actor/studio identity and asset ID. Scope collection filters to studio access; validate view values and ID input. Apply all visibility/filter conditions before a shared result/count boundary; use one consistent snapshot/facet or explicitly define acceptable concurrent count drift. Exclude file/FAWE data at the source; sign image URLs only for returned page rows. Keep default Library queries compatible and enrich only bounded page results there. Add representative query-plan/fixture checks without introducing speculative infrastructure.

**Verify:** Same asset with two actors' state; malformed/foreign collection filters; more than one page; deleted personal references; unknown view; response keys/size excluding file and FAWE fields. Check chosen indexes and explain output against a representative larger fixture.

## 6. P2 “Do not reorder under the pointer” conflicts with generic refresh rules

**Plan:** Copying updates frequency without reordering the visible list; navigation/refresh/query changes fetch new rank. Other writes refresh appropriate personal queries. Different devices refresh on focus/navigation.

**Evidence:** [refreshSchematicWorkspace](../../src/lib/schematicBulkActions.ts#L112) refreshes schematic lists, collection data and tree together. Existing [window-focus handling](../../src/pages/library/Library.tsx#L127) refreshes the tree; it does not define a refresh of personal schematic rank or star state.

**Failure:** Reusing the generic refresh after a copy or star write unexpectedly reranks Frequently Used. Alternatively, leaving current focus behavior unchanged means the promised cross-device star refresh never occurs. A pagination request can return changed ranks and repeat or skip items after another copy; deterministic tie-breaking alone does not give snapshot pagination.

**Required revision:** Add an explicit invalidation matrix: tracking acknowledgment patches local private metadata and marks rank dirty; no automatic rank fetch. Define whether favorite edits preserve current rank while updating stars. Navigation, page/filter change and window focus must have named refresh owners and a clear policy for when reranking is allowed. State that pagination sees live ranking and can shift across requests, or introduce snapshot semantics only if required; do not promise stable cross-page snapshots inadvertently.

**Verify:** Repeated copying on Frequently Used leaves visible order intact; subsequent intentional refresh reranks. Favorite changes and membership saves follow the chosen policy. Another device's star change becomes visible on focus without duplicate refresh cycles. Cover delayed refresh after a view switch and rank changes between page requests.

## 7. P2 “Latest copy” and “successful-copy counts” need operational definitions

**Plan:** Latest successful copy breaks ties; clients do not supply timestamps; acknowledgments may be retried; there is no durable queue.

**Evidence:** Existing copy completion occurs in the browser, while the proposed server receives a later acknowledgment. The plan correctly acknowledges the server cannot prove clipboard success, but does not define the timestamp source or distinguish an uncounted copy from an unknown acknowledgment outcome.

**Failure:** Copy A happens before B but A's acknowledgment arrives last, making A appear newer. A tracking response is lost after commit; a generic warning says the count failed even though it succeeded. “Each successful copy counts once” can be read as an unconditional guarantee despite browser closure and the absence of a durable queue.

**Required revision:** Define `last_retrieved_at` as a particular server-observable event. Recommended: server time when the first valid acknowledgment commits, using a monotonic update and preserving timestamp on duplicate receipt delivery. Document the tie-break as latest recorded successful copy, not exact client-side chronology. Distinguish definite rejection from unknown tracking result, and keep failure feedback independent from clipboard success. State the honest guarantee: at most one increment per valid receipt, eventually one only if its acknowledgment is delivered and committed while valid. Bound retries and avoid timestamp/counter regression under concurrent acknowledgments.

**Verify:** Out-of-order distinct acknowledgments, duplicate receipt retry after a lost response, identical timestamps and final ID tie-break, expiry during retry, browser closure and permission loss. No duplicate changes to count/time and no false claim that copying failed.

## Required plan updates

1. Separate clipboard success, visual scope, tracking lifetime and session-safe network behavior.
2. Specify fresh noncacheable receipts, validation/expiry/retention, stable verification configuration, unique-index readiness and compatibility rollout.
3. Resolve asset/actor deletion races with an explicit shared-write lifecycle protocol or an explicitly weaker retention policy.
4. Define favorite state ownership and read/write ordering across every listing; reconcile selection/dialog conflicts.
5. Freeze personal query/projection/index contracts and validate scoping before UI integration.
6. Add an action-to-view invalidation matrix and document live pagination semantics.
7. Define acknowledgment time, monotonic tie-break updates and best-effort delivery guarantees.

No implementation tests were run for this review: the features do not exist yet. Findings are inferred from the plan and inspected code; each includes checks to run during implementation. Documentation links and diff whitespace were checked separately.


## Resolution matrix — 2026-12-07

| Finding | Revised plan resolution | Verification remaining |
| --- | --- | --- |
| 1. Copy/tracking/auth lifetime | Plan §§2–3: side-effect-free request path, captured credential/session, independent tracking controller, two 5-second attempts with one 500ms backoff, no recording-driven logout or blocking copy busy state. | Deferred clipboard/route changes, same-user re-login, old-session 401, timeout and feedback isolation. |
| 2. Receipt freshness/readiness | Plan §§1–3, 8: shared-DB receipt, random token/hash, explicit identity/session binding, 10-minute acceptance and expiry + 5-minute TTL cleanup, no-store GET/client, exposed header, exact index readiness and coordinated backend-first rollout. No signing key needed. | Cache, duplicate/expiry/TTL, replica/restart, header, missing indexes and compatibility tests. |
| 3. Lifecycle race | Plan §4: all personal/receipt writers use existing owner guard first, then session-bound actor/studio/asset revalidation; same transaction cleans state/receipts on mounted single/bulk asset and member deletion. No mounted owner/studio delete route was found. | Paused-writer deletion races, actual DB cleanup, lock ordering and contention; future lifecycle writers must join protocol. |
| 4. Stale favorite hydration | Plan §6: shared authoritative personal store, monotonic row revision, mutation/read generations across both lists, pending/selection/dialog/drag locks and confirmed-state UI. | Delayed reads, stale list membership, unknown writes, last-page focus and selection preservation. |
| 5. Queries/privacy | Plan §§1–2, 5: explicit scoped indexes and lookup predicates, safe projection allowlist, actor-scoped page enrichment, snapshot/facet personal count/page, bounded metadata lookup and explicit view/input validation. | Isolation, payload, filter, count/page, index explain and representative-fixture tests. |
| 6. Refresh/ranking | Plan §7: reason-specific matrix; copy patches metadata, focus refreshes stars, nonempty Frequently Used pages keep order; navigation/query changes fetch live rank. Empty-page clamping is an explicit exception. | No-rerank interactions, one refresh owner, cross-device star focus refresh and live inter-page shifts. |
| 7. Time/delivery meaning | Plan §§1, 3: latest recorded copy uses monotonic DB time at first accepted acknowledgment update, not exact clipboard/commit time. Duplicates change neither time nor count; missing delivery can lose counts and unknown outcomes use distinct feedback. | Out-of-order acknowledgment, duplicate/lost responses, identical-time ID ties, rollback and shutdown. |

No additional user choice was needed: these decisions preserve confirmed behavior. The deliberate implementation tradeoff is studio-wide write serialization through the existing guard; measure contention before inventing a second locking system. This resolution is a planning closure, not a claim that code or runtime verification exists.
