# Favorites and Frequently Used implementation plan

Updated: 2026-12-08. Status: all six implementation steps are present locally, including reason-specific refresh coordination. Local activation completed: configured DB collections/indexes prepared and checked, backend `.env` enabled, and local API restarted. Production deployment and full authenticated browser acceptance remain separate work.

**Review status:** all seven [adversarial review](favorites-and-frequently-used-adversarial-review.md) gaps have concrete planning resolutions below. This closes planning gaps, not implementation verification. Required tests remain acceptance gates.

## Implementation progress

Step 1 adds backend personal/receipt schemas, exact named index specifications,
an additive offline preparation/read-only check script, the default-off
`PERSONAL_SCHEMATIC_STATE_ENABLED` gate and startup readiness. See the backend
[storage/rollout runbook](../../../mc-schematic-manager-server/docs/schematic-personal-state.md).
Capability discovery and direct personal list requests remain explicitly
unavailable until the guarded writers, cleanup and query APIs are implemented;
prepared storage alone must not advertise full feature support. Unknown views
are rejected instead of silently displaying Library. The staged capability restriction from steps 1–2 is lifted by step 3 below; subsequent frontend work is recorded below.

Step 1 verification (2026-12-07): 13 focused checks passed on an isolated
MongoDB 7.0.16 replica set, including actual unique/TTL indexes, actor/studio
identity separation, incompatible-index rejection and idempotent preparation.
The setup/check CLI rehearsal and 32 tag/router/metadata regression tests also
passed. New backend modules and the schematic router pass recommended JS lint;
`app.js` retains three pre-existing unused-variable errors. No live DB/index
changes or frontend feature/build verification were performed. Lifecycle races,
receipt acceptance, query plans and UI acceptance were pending after step 1.

Step 2 adds owner-guarded desired-state favorite writes and bound retrieval
receipt issuance/consumption. Every transaction revalidates actual actor model,
credential, parent ownership, studio and asset after acquiring the guard.
Single/bulk asset deletion now revalidates its actor/session/permission in that
same protocol and atomically cleans personal rows/receipts. Mounted member
deletion atomically verifies/removes its target, owner membership and personal
data. FAWE responses preserve their text body, add private/no-store plus merged
Authorization Vary and optional fresh receipts; CORS exposes the receipt header.
Failed issuance leaves the command usable. Mutation endpoints require enabled,
ready storage; capability discovery and personal list views still stay
unavailable until scoped queries/enrichment ship. No frontend recording or
personal controls are implemented yet.

Step 2 verification (2026-12-07): all 48 personal storage/write checks, 18 bulk
regressions and 24 hash/FAWE regressions passed on isolated MongoDB 7.0.16
replica-set databases, with no skipped cases. Covered both guard orders for
favorite/issuance/consumption versus asset/member deletion, cleanup rollback,
expired/duplicate/session-bound receipts, counter overflow, lost commit
acknowledgment, authentication-model permission defaults on legacy records and
consumption in replacement API processes. A small local fixture completed 13
concurrent personal/structural writes in 408 ms on the final run; this
does not establish production throughput. New service/route/test/worker code
passes recommended JS lint; existing lint errors remain in `app.js` (3), bulk
tests (1) and hash tests (3), confirmed against their pre-existing versions.
No configured application DB/indexes or frontend code changed in step 2. Query
plans, production CORS/cache visibility, MongoDB replica restart and UI/clipboard
acceptance were pending after step 2.

Step 3 adds scoped Favorites/Frequently Used aggregation pages, a bounded
personal-metadata endpoint and page-only Library/collection enrichment. Personal
counts/items/filters/labels use one read snapshot without the library write
guard. Readable collection filters are scoped to owner membership, unavailable
filters stay empty, and all lists use safe projections plus current page image
signing. Collection children no longer expose FAWE strings. List responses use
private/no-store caching with Authorization Vary. The backend capability
contract is now implemented and reports version 1 only when deployment gate
and index/topology readiness pass. The gate remains off; no frontend controls
or clipboard acknowledgment client are implemented yet.

Step 3 verification (2026-12-07): all 61 personal checks (including 13 new query
checks) and 45 existing membership/summary/tag checks passed on isolated local
replica-set DBs; none skipped. Checks cover model/studio isolation, safe fields,
bounded metadata/enrichment, filters, snapshots without a write guard, live
ranks and page clamping. A 3,000-asset/9,000-personal-row fixture used the named
ranking indexes without a blocking sort and the asset `_id_` lookup index:
1,500 Favorites source keys/docs and 2,666 Frequently Used source keys/docs;
lookup docs were 1,502/2,668. Local explain times were 254/426 ms, not production
latency guarantees. Shared frontend response fields are optional for older or
disabled APIs; TypeScript build and affected type-file lint passed. New/touched
query/service/route tests lint clean; the unchanged tag-helper regex lint error
remains (confirmed against HEAD). No live DB/index or frontend UI changes.

Step 4 adds explicit `/library/favorites` and `/library/frequently-used` routes,
fixed desktop/mobile sidebar entries and always-visible card/row stars. System
views have no collection IDs, folder tiles, collection controls or drop targets;
dragging their assets to real collections remains add-only. Capability discovery
hides unsupported controls and provides a retryable unavailable direct-route
state. Remembered locations accept both legacy collection IDs and tagged system
views under the existing actor/studio key.

One session-scoped personal store owns confirmed metadata, revision high-water
marks, per-asset pending/uncertain writes and read generations. Actor, studio,
credential and same-user login changes discard old requests/results/feedback;
delayed foreground 401s cannot clear a replacement session. Desired-state writes
never toggle blindly. Unknown outcomes stay locked until authoritative refresh.
Stale root/collection reads are replaced once after pending writes settle, using
the newest requested query/page. Confirmed unstars prune/refetch/clamp Favorites
and restore focus; unrelated Frequently Used order stays stable. Selection,
drag, dialogs and busy actions isolate stars without changing copy behavior.

Step 4 verification (2026-12-08): 16 focused personal unit tests and 36 mocked
desktop/mobile browser checks passed. Coverage includes revision/read races,
session changes, capability fallback, concurrent writes, page retention/clamp,
unknown outcomes without replay, shared card/row state, accessibility/focus,
system-view navigation/drop isolation and mobile action bounds. Production build,
focused ESLint and existing Library/collection-summary/selection/tag/membership
unit suites passed. Existing Library and selection browser regressions passed.
`BrowseSchematics.tsx` retains two pre-existing `set-state-in-effect` lint errors;
the collection detail module passes. Browser checks use mocked APIs; live DB,
production rollout and clipboard acknowledgment are not verified by these checks.

Step 5 adds uncached, captured-session FAWE retrieval and independent best-effort
receipt acknowledgment after `clipboard.writeText` resolves. Pre-copy cancellation,
failed retrieval, empty text and clipboard rejection never acknowledge. Completed
clipboard writes still record after route/selection changes or unmount, while
visual success feedback retains its existing scope. Neither receipt GET nor
background acknowledgment uses the auth-mutating foreground request path.

Recording does not hold row/card busy state, fetch lists/tree data or rerank the
visible page. It merges authoritative personal metadata through the existing
revision high-water rule. Each attempt times out after at most five seconds;
network/timeout, 429 and 5xx permit one retry after 500ms using the same receipt
and captured credential. A conservative ten-minute budget starts before retrieval;
expired budgets and changed sessions suppress dispatch/retry. The queue exists
only in memory. Missing receipts on supported APIs and definite rejections use
the unrecorded-copy warning; ambiguous outcomes use the unconfirmed warning.
Warnings coalesce once per session, and recording never clears auth or redirects.

Step 5 verification (2026-12-08): all 28 new recording unit tests and 16 existing
personal unit tests passed. The new mocked browser suite passed 22 checks for
desktop cards, rows and mobile touch, including fresh receipts, duplicate retry,
deferred clipboard/recording, route/selection cancellation, auth isolation,
warning coalescing, reload without replay and older-API copy compatibility.
Existing personal UI (36 checks) and selection browser regressions passed.
Production build, changed-module ESLint and diff whitespace checks passed.
Existing renderer externalization/chunk-size build warnings remain. No backend
code, live DB/indexes or deployment gate changed. Production cache/CORS delivery,
actual clipboard permissions and real transaction acceptance require rollout
verification; browser APIs/backend responses are mocked in these client tests.

Step 6 adds coalesced focus refresh and active-query write reconciliation. Focus
updates bounded page metadata in Library/collections/Frequently Used and refreshes
Favorites once. Existing tree focus refresh remains separately owned. Writes
recheck visible Frequently Used IDs through the bounded `ids` query filter,
intersected with studio, collection, search and tag constraints. Surviving rows
retain their order and page; missing/nonmatching rows disappear. An empty page
gets one live-rank fetch/clamp. Other active views refresh normally. Intentional
navigation/page/filter transitions always fetch live rank, so inactive ranks
cannot be reused as clean caches. Recording itself fetches no lists or tree.

Unavailable/deleted IDs invalidate personal metadata, both asset caches and
selection targets. Session-local tombstones prevent delayed metadata from
recreating deleted state. In-flight reads fail their generation check; the current
query gets a replacement. A running bulk operation still releases its busy state
after pruning; deleting a card restores focus after its immediate unmount.
Edit/upload callbacks now use workspace coordination rather than local-only
patching or an unconditional rank reload. No UI preferences or drafts are reset.

Step 6 verification (2026-12-08): 21 personal-state/coordinator unit tests and
28 recording unit tests passed, plus existing Library, collection-summary and
14 selection unit tests. The refresh browser suite passed focus coalescing,
stable ranking, bounded write/edit reconciliation, live navigation, unavailable
pruning and subsequent copy checks. Existing personal UI (36 checks), recording
(22 checks) and selection browser regressions passed. Production build and
focused changed-module lint passed; existing Browse effect lint and renderer
build warnings remain. Backend query tests passed two non-DB checks for bounded
ID validation and studio/readable-membership intersection. Twelve DB integration
cases skipped because no isolated test DB was configured for this step; prior
DB rehearsals remain historical evidence, not a rerun. No live indexes, data,
deployment configuration or gate were changed.

The gate remains off. Activation still requires the runbook's DB/index readiness,
coordinated backend rollout and real cache/CORS/clipboard acceptance checks.
Successful-copy tracking is best effort and does not reconstruct missed counts.

## Intended behavior

Fixed sidebar order, on desktop and in the mobile folder drawer:

1. Library
2. Favorites (star icon)
3. Frequently Used (usage icon)
4. Existing regular collection tree

These are personal system views of existing schematics, not shared Collection records. Favorites/counts persist in the DB per authenticated actor and resolved studio, across devices. Owners and members have independent state; owner views do not aggregate the team. Local storage holds UI preferences and remembered location only.

Confirmed choices:

- Frequently Used ranks by all-time successful-copy count descending, latest **recorded** successful copy descending, then schematic ID ascending. The server cannot observe exact client-side clipboard chronology: “latest recorded” means the first accepted acknowledgment's server timestamp, as defined below.
- Always-visible favorite star on cards and rows, including mouse-only desktops. Match current action-button styling. Card bottom-right order: touch-visible ⋯, favorite star, 3D preview. Rows keep existing direct actions plus the star, with no new menu.

Other implementation defaults:

- Favorites sorts by `favorited_at` descending, then ID ascending. Removing/re-adding puts an item first. Repeating the same desired state preserves its date.
- Frequently Used includes all assets with positive counts, with existing pagination. No arbitrary top-N cutoff. Empty accounts start empty; no backfill or inferred past usage.
- Count intentional successful FAWE clipboard copies only. Repeated deliberate copies count separately; previews, downloads, failed clipboard writes, failed retrievals and canceled pre-copy actions do not count. This measures retrieval, not placement in Minecraft.
- Recording is best effort: at most one increment per receipt; one increment if a valid acknowledgment is delivered and committed. Closing the browser, expiry, permission loss or transport failure can lose a count. No durable queue or audited-usage guarantee.
- Both entries remain available to authenticated readers when empty. No sidebar counts, new ranking controls, reset-history UI, bulk-favorite feature, shortcuts or analytics/history page.
- Reuse layouts, filters, paging, previews, editing and existing action permissions. Favoriting requires asset read access, not shared schematic/collection edit permission. Recording retrieval requires current `schematic.get_schematic` permission, including for owners under the existing permission model.
- Filters intersect with the current view. Clearing them keeps that view. Unfavoriting removes the item from Favorites after confirmed save, with page clamping and focus repair. Other memberships and usage remain intact.
- System entries cannot be renamed, deleted, nested, reordered or used as drop targets. Dragging from either personal view into a regular collection adds membership only. No synthetic source collection ID, implicit upload assignment or file duplication.
- Copying never reranks the current page. Ranking is live across separate requests, not a cross-page snapshot: page/filter/navigation changes can shift positions if usage changed. Deterministic ties do not promise immunity to those changes.

## Existing integration points

- [Library.tsx](../../src/pages/library/Library.tsx), [LibrarySidebar.tsx](../../src/pages/library/LibrarySidebar.tsx), [App.tsx](../../src/App.tsx): add explicit `library | collection | favorites | frequently-used` view state and routes `/library/favorites`, `/library/frequently-used`. Missing collection ID must no longer imply Library for every route.
- [BrowseSchematics.tsx](../../src/pages/browse_schematics/BrowseSchematics.tsx), [schematic_store.ts](../../src/store/schematic_store.ts), [collections_store.ts](../../src/store/collections_store.ts): share personal metadata and read/write generations while preserving separate asset-query ownership.
- [useSchematicSelection.ts](../../src/pages/browse_schematics/components/useSchematicSelection.ts): include personal view and query in existing actor/route/selection scope. Keep off-page batches, uncertainty recovery and current gesture behavior.
- [copy helper](../../src/pages/browse_schematics/components/methods/schematic-card-methods.ts), [customFetch](../../src/lib/custom_fetch.ts), [auth helpers](../../src/lib/auth.ts): separate clipboard success from optional recording. Current `customFetch` redirects on every 401; background acknowledgment must not use that side-effectful path.
- Backend [authentication](../../../mc-schematic-manager-server/routes/api/authenticateUser.js), [studio resolution](../../../mc-schematic-manager-server/controllers/schematics/methods/shared.js), [list query](../../../mc-schematic-manager-server/controllers/schematics/methods/getAllSchematics.js), [FAWE GET](../../../mc-schematic-manager-server/controllers/schematics/methods/getSchematicFAWEString.js), [collection details](../../../mc-schematic-manager-server/routes/api/collection/getCollection.js), [bulk deletion](../../../mc-schematic-manager-server/utils/schematicBulk.js), [member deletion](../../../mc-schematic-manager-server/routes/api/removeStudioUser.js): extend the active mounted paths, not unused legacy writers.

## 1. Personal storage and indexes

New `SchematicPersonalState` collection, identity `(studio_id, actor_kind, actor_id, schematic_id)`:

- `actor_kind` is `User` or `StudioUser`, derived from the authenticated model, never request fields. Keep the original actor when resolving the member's owner/studio.
- `is_favorite: boolean = false`, `favorited_at: Date | null`.
- `retrieval_count: nonnegative safe integer = 0`, `last_retrieved_at: Date | null`.
- `revision: nonnegative integer`, incremented on every actual favorite/count change. No-op favorite PUTs and duplicate acknowledgment do not change it or timestamps.

Indexes, with explicit names in the implementation/runbook:

- Unique identity: `{ studio_id: 1, actor_kind: 1, actor_id: 1, schematic_id: 1 }`.
- Favorites: identity's actor/studio prefix, then `{ is_favorite: 1, favorited_at: -1, schematic_id: 1 }`.
- Usage: actor/studio prefix, then `{ retrieval_count: -1, last_retrieved_at: -1, schematic_id: 1 }`.
- Asset cleanup: `{ studio_id: 1, schematic_id: 1 }`.

No unbounded user arrays or changes to shared Schematic/Collection payloads. Keep zero-count/unfavorited rows once created so their revision does not reset. Asset/actor deletion removes them. No-op unfavorite with no row returns defaults and revision zero without inserting a row. Usage writes preserve favorite fields; favorite writes preserve usage fields.

New `SchematicRetrievalReceipt` collection:

- `_id` is SHA-256 digest of a cryptographically random 32-byte token. Return the token to its caller; never store/log the raw token.
- Actor/studio/asset identity, purpose `fawe-copy`, SHA-256 digest of the issuing auth credential, `issued_at`, `expires_at`, `purge_at`, `consumed_at: Date | null`.
- `_id` uniqueness deduplicates tokens. TTL index on `purge_at` with `expireAfterSeconds: 0`; actor/studio prefix and asset-cleanup indexes support deletion.
- Receipt lifetime: 10 minutes from server issuance. Purge time: expiry + 5 minutes. Expiry is checked on every acknowledgment regardless of whether TTL cleanup has run. Missing/deleted receipts are rejected and never recreated by acknowledgment.
- Both collections use explicit collection/index creation and readiness checks, following the existing `autoIndex: false`/runbook conventions. Store receipt state in the shared DB: no signing key, process-random session secret, key rotation or replica-specific verification configuration.

## 2. API and compatibility contracts

Static routes precede `/:id` routes. All requests derive actor/studio from authentication and validate current access. Unknown view, malformed IDs, invalid booleans or unexpected mutation fields return 400; no silent fallback from an unsupported personal view to Library. Well-formed unavailable/foreign IDs never reveal other studios' personal state.

| Endpoint | Contract |
| --- | --- |
| `GET /schematics/personal-capabilities` | Returns `personal_state_version: 1`, `retrieval_receipts_version: 1` only when enabled/readiness verified; otherwise unsupported/disabled response. No sensitive state. |
| `GET /schematics?view=library\|favorites\|frequently-used` | Omitted view stays Library for old clients. Scoped/filterable, deterministic sorted personal pages with a consistent count. |
| `POST /schematics/personal-state` with `{ "schematicIds": [...] }` | 1–100 unique valid IDs. Return accessible assets' personal metadata/revisions plus unavailable IDs; no assets/files. Supports focus refresh without changing current rank. Scope unavailable responses without exposing their owner/existence elsewhere. |
| `PUT /schematics/:id/favorite` with `{ "favorite": true/false }` | Idempotent desired state. Returns authoritative personal metadata/revision. Never toggle blindly. |
| `POST /schematics/:id/retrievals` with `{ "receipt": "..." }` | Bound token validation, transactional consumption/increment; duplicate valid consumption returns current state without increment/time changes. |

Personal metadata appears in root and collection result types, only for the requesting actor. Returned fields: `is_favorite`, `favorited_at`, `retrieval_count`, `last_retrieved_at`, `personal_revision`. Default absent state is false/zero/null/revision zero. Existing tag labels, image URL generation and normal permissions remain.

FAWE GET keeps its text body and gains `Cache-Control: private, no-store`, `Vary: Authorization` (merge with existing Vary headers) and optional `X-Schematic-Retrieval-Receipt`. The copy client uses `cache: "no-store"` for that GET. Expose that exact header through current CORS options. Every successful nonempty command response attempts a fresh token; no receipt on failed retrieval/empty text. Receipt issuance revalidates current actor/session, permission and asset under the lifecycle protocol below after FAWE generation/refresh completes.

If issuance is unavailable after command generation, return the usable command without a receipt: copy still succeeds, recording is unavailable. Missing/unsupported receipt never causes another GET/copy or an invented client receipt. When current server capabilities claim support, notify once per session that usage could not be recorded; suppress obsolete-account feedback. Old clients ignore the additive header; new clients with older APIs keep copying without counting.

## 3. Clipboard completion, recording lifetime and authentication

Use a small side-effect-free request path for receipt GET and background acknowledgment, sharing safe token access/URL conventions with existing auth helpers. Capture credential and `(actor kind, actor ID, studio ID, session epoch)` before retrieval. Do not route optional recording through `customFetch`'s unconditional 401 redirect. Preserve normal foreground auth behavior elsewhere.

Sequence:

1. Retrieve with the captured credential and copy action's cancellation signal. Before clipboard invocation, require current actor/session and existing visual-action validity; canceled pre-copy actions do nothing.
2. Await `clipboard.writeText`. Rejection means no acknowledgment. Once resolved, the clipboard operation succeeded even if route/selection validity changed during the promise.
3. If actor/studio/session and credential are still current, immediately dispatch recording using the captured credential, independently of route/selection/mount cancellation. No need to keep the card mounted. Account/session changes abort recording and prevent retry; never recapture another account's cookie.
4. Do not await recording before returning copy success or releasing row/card busy state. Its failure must not enter the clipboard-error catch. Visual success feedback still obeys visual scope; recording has its own isolated error handling.
5. Each acknowledgment attempt has a 5-second client timeout. Permit one retry after 500ms, only for network failure/timeout, 429 or 5xx, within receipt expiry and while the captured session remains current. Same receipt, total at most two attempts. No retry on 400/401/403/404/410. No reload/local-storage/background queue.
6. Acknowledgment responses never clear auth, redirect, refresh ranking or affect the next account. A delayed 401 is a recording rejection only. Ignore stale-account responses and feedback. Compare credential as well as account epoch before dispatch/retry/installation, including same-user logout/login.
7. Definite rejection: “Copied. Usage could not be recorded.” Exhausted timeout/network/uncertain commit: “Copied. Usage recording could not be confirmed.” Keep successful-copy feedback and leave the clipboard intact. Coalesce repeated recording warnings per session; don't emit success toasts for recording.

Server acceptance: look up token digest; require matching purpose, actor kind/ID, studio, asset and credential digest; require unexpired receipt and current retrieval permission/asset access. Client cannot supply counts or timestamps. Under the lifecycle transaction, conditionally set `consumed_at` once, update the actor's counter and revision, and update `last_retrieved_at` monotonically with database server time at the first accepted acknowledgment update. This is not an exact commit-time or client clipboard-time measurement. A retried transaction recomputes its candidate DB time; a committed duplicate never changes time/count/revision. Keep all token consumption and counter writes in one transaction; rollback restores both. Reject unsafe counter overflow rather than wrap/regress.

## 4. Lifecycle serialization and strict deletion cleanup

Use the **existing owner/library guard** for all new personal mutations and receipt issuance/consumption, plus existing asset deletion and mounted member deletion. This deliberately replaces the earlier “avoid studio-wide serialization” suggestion. Reusing a proven write-conflict protocol is the smallest complete solution at current scale; measure contention before considering finer-grained guards.

Transaction order for every participating writer:

1. Resolve a candidate owner outside the transaction without making a liveness decision.
2. Start the existing bounded transaction helper and acquire `lockLibrary(ownerId, session)` first.
3. Re-read the actor from its actual User/StudioUser collection with the same session, verify credential and ownership relationship, resolve/revalidate Studio, then validate affected assets/permissions. Pre-guard authentication or snapshot reads alone are insufficient. Missing/deleted/moved actors or assets reject the write.
4. Read/write receipt/personal records in that transaction; preserve field ownership and versions. No external effects or toasts inside retriable callbacks. Translate tag-specific transaction errors to personal-operation errors.

Mounted lifecycle writers:

- `DELETE /schematics/:id` and `POST /schematics/bulk-delete`: extend their shared `deleteSchematics` transaction to delete personal rows and receipts for the studio/asset IDs before commit.
- `POST /remove-studio-user`: move current actor deletion, owner's membership removal, and that actor's personal/receipt cleanup into the same owner-guarded transaction. Retain existing request/permission behavior; verify the target belongs to that owner after locking.
- No owner-account or studio-deletion endpoint is mounted in the inspected `app.js`. Do not invent one. Future deletion/reassignment writers must acquire the same guard and clean corresponding personal data. Direct DB maintenance requires the same coordinated lifecycle procedure.

Outcome: if the personal write wins, subsequent deletion cleans it; if deletion wins, the later writer revalidates after the guard and cannot recreate rows. This also applies to receipt issuance and acknowledgment. Reads still join live studio assets before returning rows, so visibility never relies solely on cleanup. Actor/studio changes reset caches and prevent old-account responses from installing.

The guard increments its existing internal tree revision; personal writes do not change schematic timestamps, content/edit versions, collection memberships, order ranks or layout revision. Do not trigger tree refresh from a personal acknowledgment. Bound lock contention with the existing transaction deadline; a timed-out recording request is best effort, while an unknown favorite outcome requires reconciliation. Validate contention under representative concurrent personal and structural writes.

## 5. Queries, projections and deterministic paging

Use typed ObjectIds from existing validation helpers. Resolve collection filters only within the current studio/owner's readable collections; preserve current union semantics for multiple collection filters and current tag/search semantics. Reject malformed IDs; unavailable well-formed collection filters contribute no assets and never broaden the query. Validate `view` explicitly.

Personal views start with `SchematicPersonalState` matching the full actor/studio prefix plus `is_favorite: true` or `retrieval_count > 0`. Sort by the named personal index, then perform a pipeline lookup into live Schematics with both asset ID and studio ID plus selected asset/search/tag/collection predicates. Unwind only matching assets; stale references disappear **before** the final count/page boundary. No application-side array of all personal IDs.

Use a narrow source/lookup allowlist: schematic ID, name, description, tag IDs/labels, created/updated dates, original filename, image key, BlurHash and needed personal fields. Never include `file`, `fawe_string`, another actor's data, raw receipt or credentials. Carry ordering keys internally until page selection, then emit the same safe list DTO. Sign image URLs and resolve page labels only for returned page rows.

For each personal response, run one aggregation with a final `$facet` for `totalCount` and skip/limit items under snapshot read concern using the existing transaction infrastructure **without acquiring a write guard**. All predicates run before the facet. The count/page share a read snapshot; separate requests use fresh snapshots. Keep queries bounded by current pagination (max 100); explain/test the proposed indexes and join cost on a representative fixture. If server pagination is beyond the final page, refetch the clamped last page once using existing conventions.

Default Library and collection endpoints keep their existing bounded asset paging/query semantics and safe projections. Enrich their returned page only with an actor/studio-scoped personal lookup (at most 100 IDs), using the same read session if present. Do not add an expensive whole-personal-library join to unfiltered Library. Existing independent asset total-count semantics need not become a new global snapshot guarantee in this phase.

## 6. Authoritative UI state and selection safety

A shared personal-state store owns per-asset metadata/revision, pending favorite writes and a personal-mutation generation, scoped by actor/studio/session. Root/collection stores own asset records and result-ID order, not independent favorite truth. Render stars through that personal store; personal responses merge metadata only, never unrelated names/images/tags.

- Merge only nondecreasing `personal_revision` within the same scope. Missing state defaults at revision zero; keep high-water state for the current session, even when an item leaves a page. Serialized server writes and retained empty rows prevent revision reset.
- Capture account/view/query/read request generation and personal-mutation generation on each list read. Starting and completing a favorite mutation invalidates incompatible in-flight installations in both listing stores. Drop stale results; issue one current-query replacement after pending writes settle. Revision merge alone is not enough for Favorites membership/counts.
- Favorite requests are serialized per asset and use confirmed-state UI. Disable the star while pending, during selection mode, active workspace drag, a confirmation dialog, bulk busy state or uncertain operation. Prevent selection/drag/destructive-dialog targets from including an asset whose star write is pending. Unrelated selection remains usable.
- Successful unstar in Favorites removes the row, adjusts/clamps pagination, and restores focus to a surviving item/list; never toggle selection or copy. Other views patch the star in place. Preserve unrelated selections, filters, edit/upload drafts and collection memberships.
- An unknown favorite outcome keeps that asset's star blocked until a successful authoritative read reconciles it; navigation alone cannot clear the block. No blind replay that might overwrite a later device's choice. Across devices, the server's last committed desired state wins; refreshed state has the higher revision.
- Extend remembered location with tagged actor/studio-scoped view data; accept existing collection-ID values. Missing/inaccessible real collections fall back to Library. Personal views show their own heading/breadcrumb, with no root child-folder tiles or real-collection controls. Keep native history and one active sidebar entry.
- Stars use explicit Add/Remove accessible labels and pressed state; stop click/hold/drag propagation into primary copy/selection. Menus remain neutral on opening. Preserve touch-visible ⋯ and the isolated preview action.

## 7. Refresh and invalidation matrix

One workspace coordinator owns each refresh cycle. Add reason-specific entry points to existing refresh coordination; do not call the current broad `refreshSchematicWorkspace` unchanged for every personal event. “Metadata refresh” uses the bounded personal-state endpoint for current page IDs, preserving result-ID order; unavailable IDs are pruned without inserting other assets under the pointer.

| Trigger | Current visible list | Other queries / state |
| --- | --- | --- |
| Successful recording | Merge count/time/revision only; preserve order | Mark Frequently Used rank dirty; no tree/collection/list fetch |
| Favorite confirmed | Patch all cached stars; Favorites refetch/clamp once after pending favorite writes settle | Mark inactive Favorites query dirty; Frequently Used retains current order |
| Window focus | Personal metadata refresh in current Library/collection/Frequently Used page; Favorites gets one current-query refresh | Dirty rank stays dirty; no automatic Frequently Used rerank. Existing tree refresh remains separately owned |
| Navigate, change page/filter, clear filters, explicit reload | Fetch current view's live sorted page once | Clear that query's dirty state on successful installation |
| Edit, collection-membership save, upload | Refresh active asset query with current filters; on Frequently Used reconcile existing visible IDs/metadata and prune no-longer-matching IDs without reranking | Mark ranked query dirty for next navigation/query change; refresh collection/tree data only when affected |
| Delete asset | Remove unavailable IDs immediately; refresh/clamp Favorites/ordinary views once; Frequently Used prunes in place | Invalidate affected caches and selection; never retain deleted personal state |
| Account/studio/session change | Abort/reset scope; no old-result installation or feedback | Drop personal caches, generations and pending in-memory recording retries |

Frequently Used can temporarily show fewer rows after pruning; the next intentional query transition fills from fresh rank. If a page becomes empty, clamp/refetch it once as a correctness exception. Favorite writes, recording and focus do not reorder a nonempty Frequently Used page. Pagination uses live ranks across requests; no snapshot token or extra “refresh ranking” UI is introduced.

## 8. Readiness and rollout

Add explicit backend `PERSONAL_SCHEMATIC_STATE_ENABLED` gate, default off. Prepare new collections and the exact unique/ranking/cleanup/TTL indexes through an additive script/runbook; verify actual key patterns, uniqueness and TTL options. No asset-data migration or automatic startup index creation. When enabled, startup readiness must fail before accepting personal traffic if required indexes are missing/wrong. Disabled/unsupported personal routes cannot silently return Library content; normal copying and legacy Library work.

Deploy all API writers—including member/asset deletion and cache/CORS/receipt behavior—before enabling the gate. Drain older processes during this coordinated backend rollout: mixed legacy deletion writers do not honor the cleanup contract. Verify capabilities and cross-origin receipt header visibility, then enable the matching frontend. Frontend without capability support hides/disables new personal controls and gives a clear unavailable state for direct personal routes. Missing receipts never block copy.

Rollback: disable frontend personal UI and gate, drain incompatible writers, retain both new DB collections/indexes (no destructive rollback). Existing uploads/assets/memberships remain untouched. Re-enable only after readiness/writer checks; downtime in recording does not reconstruct missing usage. Document that old clients still copy successfully but do not acknowledge usage.

## Implementation order and acceptance

1. Implement additive models/index preparation and capability/readiness contract; finalize runbook. No live execution without deployment scope.
2. Implement owner-guarded personal/receipt services and mounted deletion integrations; isolated transaction/race tests first.
3. Implement scoped query pipelines, bounded metadata endpoint, safe projections and verified query plans.
4. Implement explicit system routes/sidebar, authoritative personal store, generation/revision rules and visible star controls.
5. Split clipboard/feedback/recording lifetimes, captured credentials, independent bounded retry and nonblocking outcome feedback.
6. Connect reason-specific invalidation, remembered location and query/selection behavior; run focused regressions and update overhaul status only for implemented work.

Required checks:

- Two account models, members/owner in the same studio, multiple studios, read-only accounts, foreign/malformed IDs and unknown views. Personal metadata, receipts and credentials never cross scopes.
- Concurrent first writes, rapid desired-state changes, stale reads before/after mutations, higher-revision merges, last favorite on a page, off-page selection/dialog locks, account/session switches and same-account re-login. Unknown favorite outcomes remain blocked until read reconciliation.
- Pause personal upserts/receipt issuance/consumption around guard acquisition; race single/bulk asset or member deletion. Inspect DB records and visibility; no orphan recreation, deadlocks, asset timestamp/edit-version changes or missed cleanup.
- Distinct deliberate GET/copy actions with caching enabled yield fresh receipts/counts; duplicate/concurrent acknowledgment and lost response increment once without changing duplicate timestamps. Test expiry before/after TTL cleanup, token/purpose/actor/session/asset mismatch, rollback/unknown commit, replica restart and readiness without required indexes.
- Deferred clipboard success then route/selection change still dispatches recording for the same current session. Failed clipboard/GET/canceled pre-copy action dispatches none. Tracking timeout never holds copy controls busy. Delayed old-account 401 never logs out the new account. Two-attempt bound, credential-change cancellation, warning coalescing and browser shutdown remain honest best-effort behavior.
- Personal sorting/ties, server filters, safe DTOs without file/FAWE/receipt fields, consistent personal count/page snapshots, live inter-page shifts and page clamping. Check representative query plans/guard contention before broadening implementation.
- Matrix-driven no-rerank copy/favorite/focus behavior, new rank on navigation/filter/page change, delayed view refresh, changed collection filters and deletion pruning. One owner per fetch; preserve unrelated drafts/selection.
- Desktop/mobile stars, touch ⋯, neutral context menus, previews, copy feedback, hold selection, existing bulk operations, collection drag semantics, empty/loading/error states and location backward compatibility.
- Backend isolated DB suites; frontend focused unit/browser suites, production build and affected-file lint. Report existing lint debt, skipped checks and runtime observations separately. Planning resolutions are not passing-test claims.

## Local activation — 2026-12-08

At the user’s request, stopped the local API, ran additive `prepare:personal -- prepare --offline` against the configured DB, and passed `prepare:personal -- check`. Saved `PERSONAL_SCHEMATIC_STATE_ENABLED=true` in backend `.env` and restarted the local API on port 3000. Startup DB/index readiness passed. Real HTTP checks verified the authentication boundary (401 without a token), allowed frontend origin, receipt-header CORS exposure and recording preflight (204). Existing frontend dev server remains running; reload Library to rediscover capabilities. No assets, memberships, users or prior usage counts were migrated or synthesized. Authenticated clipboard/receipt behavior remains for the user to exercise.
