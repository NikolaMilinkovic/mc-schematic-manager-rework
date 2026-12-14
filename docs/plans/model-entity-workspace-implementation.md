# Models & Entities workspace — implementation plan

Updated: 2026-12-14.
Status: M1/M2 and the M3/M4 multi-file creation/attachment slice are implemented
locally and verified. Local model/file indexes and flags are enabled at the user's
request. Remaining M3/M4 features and M5/M6 are pending; no deployment occurred.

This is the detailed plan for the Models & Entities browser and multi-file asset
detail page discussed with the user. It expands P3/P4 of the
[platform execution plan](studio-asset-platform-implementation.md), following the
[platform scope](studio-asset-platform.md) and
[adversarial resolutions](studio-asset-platform-adversarial-review.md).
The platform plan remains authoritative for shared storage, concurrency and
rollout rules. This document adds bounded read-only text/JSON and audio previews
to the image-preview scope. Interactive model rendering remains a later feature.

Follow the [style reference](../STYLE_REFERENCE.md) and
[modal guide](../styles/MODALS.md). Record implementation evidence, commands and
remaining environment limits against each milestone as work completes.

## Tag scope correction

Models/entities and their new collections have no tags. Remove tag fields from
creation/editing, filters, cards/detail, API payloads/DTOs, schema and required
indexes. Reject tag mutations/filters; do not consult schematic vocabulary or block
schematic tag deletion on old entity metadata. Existing stored fields/indexes may
remain inert without destructive migration. Existing schematic tag behavior stays
unchanged. This supersedes earlier tag-related implementation evidence below.

## Bedrock workflow amendment (2026-12-14)

This amendment supersedes earlier mandatory Kind controls and kind-filter UI.
A Bedrock model is geometry; an entity also has resource/client definitions and
behavior. See [Microsoft's entity guide](https://learn.microsoft.com/en-us/minecraft/creator/documents/introductiontoaddentity?view=minecraft-bedrock-stable)
and [modeling guide](https://learn.microsoft.com/en-us/minecraft/creator/documents/entitymodelingandanimation?view=minecraft-bedrock-stable).
They are related concepts, not two competing creation workflows. Keep one Models
& Entities browser and one logical bundle, with optional geometry/source, texture,
client entity, behavior and other attachment roles. Model-only/partial bundles
are valid. Remove the required category selector and kind filter. Retain existing
`kind` data/API compatibility; omitted new kind defaults to entity without migrating
or relabeling existing stored records.

Drop several files on this browser to open one creation/review dialog. Drop on a
detail to attach to that record. Both also provide a multi-file chooser. Review
names, role suggestions/manual roles, export paths and local previews, then create
one stable record and upload its files sequentially. Failed/unknown work keeps the
saved record and successful links. Explicit retry reconciles status before sending
bytes; it never creates another asset merely to retry an attachment.

Original schematic drop behavior remains scoped to the schematic workspace.
No archive/directory import or automatic Bedrock dependency graph is implied.

## 1. Outcome and boundaries

The browser shows one **Bone Dragon** asset. Opening it shows its metadata and
attachments. Selecting an attachment updates one shared preview pane. Several
uploaded files belong to that asset; they do not become separate asset cards.

- Add **Models & Entities** beside Schematics in Library and project navigation.
  Keep the stable type key `model_entity`, route segment `models-entities`, and
  editable kind `model|entity`. No separate model and entity modules.
- Offer cards and rows using existing schematic workspace styling. Each item
  represents one logical asset, with optional thumbnail, name and
  file count. Planned assets have a consistent placeholder.
- Use a full detail page with grouped files and an adjacent selected-file preview.
  Keep asset metadata editing in the shared AppModal pattern.
- Collections organize logical assets. Attachment role groups organize files
  inside an asset. Neither grouping creates project ownership or copies bytes.
- Support planned creation without files, thumbnail, preview or AI. Planned state
  is derived from no committed attachments; populated does not mean Minecraft-ready.
- Preserve the asset ID as metadata, attachments and thumbnail change.

Excluded: interactive Blockbench/geometry/animation rendering, editable JSON,
automatic dependency discovery, Bedrock pack validation/assembly, archive/folder
import, a global file manager, version-history UI, cross-project copy and automatic
shared-file updates. P5 copy remains a separate package. No schematic migration
or change to schematic duplicate rules is included.

## 2. Navigation, browser and detail behavior

### Routes and context

Use the existing router and static type registry. Proposed frontend routes:

| Route | Purpose |
| --- | --- |
| `/library/models-entities` | All accessible studio models/entities, across projects and No project. |
| `/projects/:projectId/models-entities` | Assets owned by one project. |
| `/library/models-entities/:assetId` | Canonical full-page asset detail, independent of project membership. |
| `/library/favorites/models-entities` | New-type favorites, after the personal-state milestone. |
| `/library/frequently-used/models-entities` | New-type successful retrieval ranking, after that milestone. |

- Project parent clicks keep their existing expand/collapse behavior. The type
  leaf opens its asset list immediately; no landing folder or overview is required.
- Hide unsupported leaves/actions. A disabled file service must not hide usable
  planned records once planned CRUD and its UI are ready.
- Keep Library free of a global project filter. Its results include all projects;
  project leaves provide scoped results. Show project context on global items.
- Browser filters: literal name/description search and sorting,
  pagination and cards/rows. Planned-state filtering can be added only with a
  server-defined query; do not filter one loaded page and imply complete results.
- Detail navigation retains validated return context: section, project, collection,
  query, page and scroll position. Browser Back returns to that context. Direct
  entry and login return work without navigation state; fallback is the authorized
  owning-project browser, or Library when that project context is unavailable.
- File selection may use an `attachment` query parameter containing a link ID.
  Validate it against the loaded asset. Removed/unknown links select a safe
  fallback. Never store signed URLs in routes, preferences or durable cache keys.
- Extend saved-location validation deliberately. Preserve old schematic routes,
  legacy collection links and the existing workspace comparison toggle.

### Browser and creation

- Reuse existing search controls, loading/error/empty states, pagination,
  card/row action recipes and responsive rail/drawer. Do not redesign schematics.
- Card/row activation opens the asset. Preview controls must not change that into
  a schematic-style command-copy action. Menus remain keyboard/touch accessible.
- **New asset** opens Name and Description in AppModal. Project context
  prefills the destination; Library offers explicit Project or No project.
  Name is required; description and files are optional.
- Save creates one planned record before any attachment work. Open its detail
  page, where **Add files** can attach several selected files to that same ID.
- Add-files/drop areas exist only within a known asset detail and only with edit
  permission and file readiness. Global OS file drops must not guess an entity
  or route model files into the schematic upload queue.
- Counts represent logical assets once. Attachment counts never inflate browser
  totals. Thumbnail failure uses a placeholder without breaking card activation.

### Asset detail

Desktop layout:

```text
Projects / t4 / Models & Entities / Bone Dragon
Bone Dragon                         Edit   Add files   Download all
Entity · Boss, Undead
Description and related asset links
-----------------------------------------------------------------
Files                               Selected file
  Editable source                   bone_dragon.png · Textures
    bone_dragon.bbmodel              [preview]
  Geometry                          Zoom / fit for images
    bone_dragon.geo.json             Role, size and export path
  Textures                          Download · Replace · Unlink
    bone_dragon.png
    bone_dragon_frost.png
  Animation definitions
    bone_dragon.animation.json
```

- Left pane uses compact, independently collapsible role groups with filenames,
  type indicators and sizes. Hide empty groups; default unknown roles to Other.
- Clicking a file switches the right pane without a new modal or page. Keep the
  selected row visible. Previous/Next steps through the current stable file order;
  pause audio and release the old preview before switching.
- Default selection: last valid attachment for this asset/session, otherwise the
  first image, otherwise the first attachment. A separately uploaded thumbnail
  is not silently substituted for an attachment's preview.
- Show export path as metadata; do not require navigating directories to inspect
  files. A path-tree view is a possible follow-up, not another initial browser.
- Provide selected-file Download and, with edit permission, Replace, role/path
  editing and Unlink. Asset deletion and unlink use existing confirmation recipes.
  Explain that unlink removes this attachment; shared users of the file remain.
- Planned detail shows its saved metadata and **No files attached yet**, plus
  Add files when available. Empty state must not imply a failed upload.
- On phones, show the file list first. Selecting a file opens its full-width
  preview with **All files** back navigation. Local Back restores file selection
  and list position before leaving the asset. Avoid stacked nested dialogs.
- Preserve drafts and pending operations across file selection and SPA navigation.
  Unsaved metadata edits get the shared dismissal guard. Account changes clear
  drafts and all private preview resources.

## 3. Records, CRUD and permissions

### ModelEntity foundation

Implement a separate ModelEntity model with explicit collection name
`modelentities`, matching the existing project-deletion inventory. Proposed fields:

- `_id`, immutable `studio_id`, nullable `project_id` with explicit `null` default.
- `name`, `description`, `kind` (compatibility only), timestamps and `revision`.
- Empty attachment links and nullable thumbnail reference, reserved for the file
  milestone. Metadata endpoints reject client-written file references.
- Private creator identity, immutable create key/fingerprint and deletion tombstone,
  following the existing Project retry pattern. Never expose these in public DTOs.

Use the existing Project text bounds where suitable: name 1–120 characters,
description at most 4000; reject controls and unknown fields. Tag fields are not accepted. Names need not be unique.

Creation accepts an Idempotency-Key. Same actor/key/input returns the same result;
changed input conflicts. Deletion retains retry identity so replay cannot resurrect
the asset. PATCH and DELETE require `expected_revision`. PATCH changes metadata,
not project ownership. Do not expose moves until file/membership/relation scope
constraints are implemented together.

Lists return paginated summaries, safe thumbnail metadata, derived planned state
and committed file counts; no binaries or complete attachment manifests. Detail
returns a bounded manifest. Use deterministic sort tie-breakers and apply filters
before count/page. Scope contract remains `project=all|none|<id>`.

### Authorization and consistency

- Resolve studio/actor from existing authentication. Enforce
  `model_entity.{read,create,edit,delete,download,copy}` explicitly; missing managed
  grants deny. Persist grants and add owner-managed editor/server allowlists.
  Legacy updates omitting this group preserve it. Never derive access from
  schematic grants. Copy remains unavailable until P5 despite its permission field.
- Model metadata requires read; creation/edit/deletion require their action grants.
  Original-file previews/downloads require read plus download. Upload, replacement,
  unlink and thumbnail changes require read plus edit.
- Safe thumbnail derivatives may be displayed with asset read permission. Their
  endpoint must authorize that derivative specifically; it must not grant access
  to arbitrary original attachments. Without an authorized thumbnail, show a placeholder.
- Project navigation/metadata follows existing project-read rules. Model APIs
  independently enforce studio/model permissions; no new per-project ACL system.
- Acquire the existing owner library guard first for writes, then recheck active
  actor, project, scope and revision inside the transaction. Keep lock order
  consistent across processes and perform no S3 work inside a retried DB callback.
- Keep schematic tag deletion independent of model/entity records.
- Update project deletion's existing `modelentities` inventory to count live records,
  not deleted tombstones. Planned records block project deletion. Outstanding
  non-deleted AssetFile/recovery work continues to block unsafe deletion.
- Before relation activation, extend deletion guards on every supported target,
  including schematic single/bulk delete. Required `uses` links block deletion;
  optional `related` links can be removed transactionally with the asset.

### API families

Follow existing router/DTO/error conventions; finalize exact request and response
shapes in M1 before wiring UI. Do not introduce a dynamic all-types asset router.

| API | Contract |
| --- | --- |
| `GET/POST /model-entities` | Scoped list and retry-safe planned creation. |
| `GET/PATCH/DELETE /model-entities/:id` | Detail, revision-guarded metadata update and guarded deletion. |
| Owner-only model grant endpoint | Reuse the dedicated Project grant pattern with guarded permission revision. |
| `POST /model-entities/:id/uploads` | Reserve one immutable upload intent. |
| `PUT /asset-uploads/:id/content` | One bounded multipart file, storage verification and attachment commit. |
| `GET /asset-uploads/:id` | Reconcile pending, failed, stored or completed work. |
| `POST /asset-uploads/:id/attach` | Retry stored bytes using a separate mutation key and refreshed asset revision. |
| Model attachment endpoints | Attach-existing, replace, role/path update and unlink by validated attachment identity. |
| `GET /asset-files/:id/download-url` | Authorize through accessible live references; issue short-lived access and retrieval receipt as appropriate. |
| Model thumbnail/preview access | Authorize safe derivatives and bounded original previews without exposing storage keys. |
| Model bundle/retrieval endpoints | Bounded selected/all ZIP and deduplicated successful-retrieval acknowledgment. |

Use stable machine-readable errors for invalid input, forbidden/unavailable access,
revision/key conflicts, missing references, limits, storage failure and uncertain
commit. Preserve non-disclosure behavior for cross-studio IDs. Network uncertainty
must remain distinct from a confirmed failure.

## 4. Attachments, previews and retrieval

### Attachment contract and upload flow

- Links have stable attachment IDs, AssetFile IDs, role and optional safe relative
  export path. Replacement preserves the selected link identity while changing
  its immutable file reference. File storage identity never depends on a filename.
- Roles initially cover editable source, geometry, textures, animation definitions,
  animation logic, rendering logic, client entity, gameplay behavior, sound,
  effects and Other. These are optional labels, not required pack components.
  Allow manual assignment; do not classify JSON solely from its extension.
- Normalize export paths and reject traversal, absolute/drive paths, control
  characters and collisions. Check case-insensitive collisions for portable ZIPs.
  Missing paths use sanitized filenames; users resolve duplicates before commit.
  Original bytes remain intact, including unsupported formats.
- Use the existing configured private S3 bucket and new prefixes from P3. Implement
  AssetFile/AssetOperation, shared DB reservations, cleanup leases and reconciliation
  before activation. Follow `pending → stored → attached → deleting → deleted`.
- One multi-file UI selection creates a batch bound to the captured actor, studio,
  asset and project. Transport remains one binary multipart file per request.
  Serialize attachment commits per asset, reserving each next intent against the
  authoritative revision returned by the previous commit.
- Per-file UI states: queued, uploading, finalizing, attached, failed, canceled and
  outcome unknown. Show per-file failures; keep confirmed attachments. A cancellation
  or closed page does not prove server rollback. Reconcile before retransmission.
- Retry stored attachment with a new attachment mutation identity; retain the
  original upload fingerprint. Never silently rebase a concurrent user's edit.
- Pending work lives above the detail component and remains discoverable after
  navigation within the current session. Reload recovery reconciles server work;
  untransmitted local files require reselection. Do not persist binary files or
  signed URLs in localStorage.
- Replacing/unlinking only changes the current asset's link. Shared-file checks,
  export/copy/access leases and delayed cleanup protect other references and URLs.
  A separate uploaded thumbnail follows the same guarded file lifecycle.

### Preview contract

Fetch only the selected file/derivative on demand. Introduce configurable preview
budgets and expose effective supported kinds/limits through capabilities before
enabling controls. Proposed initial defaults, separate from original upload limits:

| Preview | Initial behavior / bound |
| --- | --- |
| Raster image | PNG/JPEG/WebP allowlist; fit/zoom, checkerboard and pixel-friendly scaling. At most 8 MiB transferred and 16 megapixels decoded; generate a bounded derivative or offer download for larger originals. |
| JSON/text | At most 1 MiB; render escaped read-only text. Optional JSON formatting must be bounded and preserve access to raw text; invalid JSON remains inspectable as text. |
| Audio | Browser-supported audio, initially OGG; native controls, no autoplay, at most 10 MiB fetched into the selected preview. Unsupported codecs and larger files use download fallback. |
| Other | Name, role, original filename, size, export path and Download; no parsing requirement. |

- Validate type/content before preview. Uploaded HTML/SVG is never inserted into
  the page, and files/scripts are never executed. MIME/extension alone is not
  sufficient to allow active content. Bound decoding/formatting work as well as bytes.
- Return or generate derivatives without changing original attachments. Uploads
  remain valid even if preview generation fails; show an unavailable state and
  download action. Thumbnail choice is explicit: upload an image or choose a
  supported attached image. No automatic `.bbmodel` rendering is implied.
- Use abortable selected-file requests, bounded object-URL caches and resource
  disposal. Pause media and revoke URLs on switch, unlink, logout and unmount.
  Late responses cannot replace a newer selection or another account's preview.
- Handle expired signed access with bounded reauthorization, preserving current
  selection. Verify actual browser GET/CORS before file activation; no permanent
  S3 URL or credential enters the record, route or saved UI state.
- Preview failures must not mark an attachment as missing bytes. Metadata-only,
  permission-denied, unsupported, too-large, loading and transfer-error states
  need distinct messages and appropriate actions.

### Downloads and usage

- Offer one-file Download and selected/all-file ZIP. Preserve sanitized filenames
  and intended safe relative paths; reject collisions before generating the ZIP.
- Enforce existing source-byte limits plus explicit ZIP output, temp-disk and
  concurrency budgets. Bound in-app transfer/memory; reject excess before starting.
- Capture attachment/file revisions for the export and protect its sources with
  leases. Unknown or failed exports remain queryable/recoverable; partial output
  must not be presented as a successful complete archive.
- Download completes an in-app transfer, then acknowledges a server receipt once.
  URL issuance, detail views, image/text/audio previews, failed/canceled transfers
  and acknowledgment retries must not increase usage. ZIP counts once per logical
  retrieval, not once per member file. Preserve schematic retrieval semantics.

## 5. State ownership and code integration

Reuse existing helpers/dependencies before adding components or packages. Suggested
file boundaries are implementation guidance, not a required abstraction hierarchy.

| Existing area | Planned integration |
| --- | --- |
| `src/lib/assetTypes.ts` | Keep stable key/label/segment; add supported navigation behavior only when ready. |
| `src/App.tsx` | Add explicit browser/canonical detail routes and authenticated direct-entry handling. |
| `src/pages/projects/PlatformLibrary.tsx`, `PlatformNavigation.tsx` | Dispatch the new browser; preserve rail, flyouts, search, pins, collapse and mobile behavior. |
| `src/store/platform_store.ts`, `src/lib/projectContracts.ts` | Extend capability parsing and valid remembered routes without disturbing current project caches. |
| New model/entity contracts, API/store and page modules | Own DTO validation, list/detail state, drafts, attachment operation state and previews. Keep binaries out of normalized asset stores. |
| AppModal, ActionConfirmModal, shared controls | Reuse editing, confirmation, focus and button/field patterns. |
| Backend Project service/readiness/index tooling | Reuse strict inputs, auth/transaction guards, revision/retry patterns and explicit preparation. |
| Backend `studioTags`, `libraryGuard`, S3 utilities | Extend guarded references; add immutable binary helpers beside legacy S3 functions. |

Cache keys include session generation, actor/studio, section, type, project,
collection and query as relevant. Detail identity is asset ID; preview identity is
asset/link/file version. Reject stale responses after navigation, replacement,
logout or account switch. Never let a delayed list overwrite newer detail/mutation
state. Confirmed writes invalidate affected lists/counts and personal views.

Metadata conflicts preserve drafts and require review against current state.
Unknown creation retries retain the same key and input. Unknown edits/deletes
reload authoritative state before any new revision-based write; do not infer a
definite abort from a local rollback. File unknowns use their operation endpoints.

## 6. Delivery milestones and gates

All checkboxes start open. Each milestone can merge with capabilities off; live
file acceptance does not block isolated planned-record work.

### M1 — Planned ModelEntity backend (first implementation slice; P3.1)

- [x] Finalize DTOs, filter/sort bounds, errors, retry/deletion semantics and model
  grants against current router conventions.
- [x] Implement schema, explicit indexes, readiness checks and offline preparation.
- [x] Implement scoped list/create/detail/update/delete with guarded transactions.
- [x] Persist model grants and implement owner-only guarded permission editing.
- [x] Extend project/tag deletion and tag-assignment concurrency guards.
- [x] Add isolated DB/API checks, including multi-process deletion/create races.

**Gate:** a fileless Bone Dragon can be created, listed, read, edited and deleted;
retries preserve identity, stale revisions conflict, forbidden scopes stay hidden,
and project/tag races leave no dangling references. No S3 call is required.

### M2 — Planned browser and detail UI (incremental P4)

- [x] Add capability/permission parsing, managed-user grant controls and type leaves.
- [x] Add cards/rows, filters, pagination and project/Library contexts.
- [x] Add planned create/edit/delete, canonical detail and return-context handling.
- [x] Add empty/forbidden/unavailable/conflict states and mobile/keyboard behavior.
- [x] Verify shared schematic navigation and direct-link compatibility.

**Gate:** permitted owner/member can manage planned records through real backend
contracts. No file controls or personal/collection leaves appear prematurely.
`model_entities` may advertise planned CRUD after readiness; `asset_files` and
`asset_copy` remain false. UI links also require the shipped frontend module.

### M3 — Reusable file services (P3 remainder)

- [ ] Implement AssetFile/AssetOperation indexes, limits/reservations and leases.
- [ ] Implement multipart, conditional S3 creation, checksum verification, guarded
  attach/replace/unlink and explicit status/stored-attach recovery endpoints.
- [ ] Implement thumbnail/derivative lifecycle, safe access and bounded preview APIs.
- [ ] Implement cleanup/temp recovery; document worker scheduling, monitoring and
  readiness checks in the backend runbook.
- [ ] Test storage/commit gaps, shared references and cleanup/access races.
- [ ] Complete disposable-prefix storage/browser acceptance from the platform plan.

**Gate:** no attached record without verified bytes; retries attach once; failed
and uncertain work reconciles; shared files and issued access survive safe cleanup.
Bucket metadata audit success alone cannot enable file capabilities.

### M4 — Multi-file detail, previews and downloads (P4 core)

- [ ] Add bound-to-asset multi-file selection/drop, sequential commits and progress.
- [ ] Add grouped file rows, stable selection, mobile file navigation and link edits.
- [ ] Add bounded image, read-only text/JSON and supported audio previews.
- [ ] Add explicit thumbnail selection, safe fallback and original-file downloads.
- [ ] Add selected/all ZIP retrieval and receipt acknowledgment before usage ranking.
- [ ] Verify reload/unknown recovery, per-file retry, conflicts and resource disposal.

**Gate:** Bone Dragon keeps its ID as files arrive. Each supported file is easy to
inspect; unsupported files remain retrievable unchanged. Partial failures preserve
successful work, and previews never count as retrievals.

### M5 — Organization and personal views (remaining P4)

- [ ] Add scoped typed collections/memberships using existing hierarchy safeguards;
  collections contain assets, not their individual attachments.
- [ ] Add manual `uses`/`related` links, scoped direct navigation and target guards.
- [ ] Keep new collection records independent of schematic tags.
- [ ] Add new-type favorites, receipt-backed Frequently Used and their navigation.

**Gate:** collection/relation writes cannot cross scope; required-link deletion
guards cover every target/writer. Favorites/usage belong to actor plus asset,
independent of the route used to open it. P4 is not complete before this milestone.

### M6 — Environment acceptance and release (P6)

- [ ] Run affected regressions, frontend build, scoped lint and environment-specific
  owner/member acceptance; label real versus mocked coverage.
- [ ] Deploy compatible backend writers with features off; prepare only required
  indexes/worker/storage configuration, then deploy UI and enable completed actions.
- [ ] Verify abandoned uploads, cleanup retries, signed-access failure and coordinated
  MongoDB/S3 restore procedure. Disable new writes/actions safely for rollback;
  preserve authorized access to saved records/files through a compatible backend.

**Gate:** release evidence names the environment and enabled actions. Planning and
local tests do not authorize production DB changes, S3 mutations or deployment.

## 7. Verification matrix and completion example

| Area | Required focused coverage |
| --- | --- |
| CRUD/auth | Owner/member/no grants; cross-studio IDs; No project; strict inputs/query injection; create same/different-key input; deletion replay; stale revision; revoked session/studio. |
| Concurrency | Project delete versus create/upload; tag delete versus assignment; two editors/replacements; shared unlink versus attach/cleanup; tombstones excluded from live-content checks. |
| Browser/routes | Library/project scoping; literal search; pagination; cards/rows; direct entry/login return; browser Back; stale query/account responses; hidden unsupported leaves. |
| Upload/recovery | Several files attach to one ID; latest revision per intent; partial failure; cancellation/unknown commit; stored-attach retry; reload/reselection; captured destination after navigation. |
| Preview | Image zoom/transparency/pixel scaling; invalid/large JSON; HTML/SVG fallback; image dimensions; unsupported codec/format; expired access; stale selection; disposal and audio pause. |
| File access/export | Metadata-only member; unauthorized thumbnail/original access; private/signed browser GET/CORS; safe paths/collisions; ZIP budgets/leases; successful and failed/canceled acknowledgment. |
| Organization | Scope/cycle/order guards; uses target deletion including schematics; optional-link cleanup; favorites and usage independent of browsing context. |
| Responsive/accessibility | Desktop split panes; 320px mobile flow; touch/keyboard actions; focus restoration/confirmation; readable long paths; reduced motion; no clipped controls. |

Use disposable transaction-capable DBs with existing destructive-test guards.
S3 tests use generated disposable keys under an agreed test prefix; no production
asset deletion. Mock tests must not be reported as live acceptance.

Run `npm run build` and changed-module ESLint after frontend implementation.
Add focused model/entity contract, DB/API and browser commands as code lands;
they do not exist yet. When shared paths change, run relevant existing project,
library, tags, membership, selection, metadata, personal, preview/link and
upload-queue/review regressions from the platform plan.

Completion walkthrough:

1. Create Bone Dragon in project t4 as an Entity with no files; see one planned card.
2. Attach source, geometry, two textures, animation and optional additional files.
   Saved card/detail keep the original asset ID and show committed files only.
3. Switch image, JSON and supported audio previews; unsupported formats offer
   download. On mobile, return from preview to the same selected file row.
4. Fail one upload and retry it without duplicating successful links. Reconcile
   an unknown attachment result before sending its bytes again.
5. Replace/unlink a shared texture without changing another asset's attachment.
6. Organize under Bosses, navigate related assets, favorite and retrieve a ZIP.
   Only the completed explicit retrieval increments Frequently Used, once.
7. Repeat as a permitted member; verify missing grants, stale edits and account
   changes cannot expose private content or overwrite another user's work.

## 8. Implementation evidence

M1 (2026-12-14): strict ModelEntity schema and metadata contracts, scoped CRUD,
creation retry identity/deletion tombstones, revision conflicts, persisted guarded
model grants, explicit index preparation/readiness and default-off activation are
implemented in the backend. Existing authenticated studio transactions and owner
library guard are reused. Project deletion ignores deleted model tombstones;
managed tag deletion checks live model references and coordinates assignments.

See the backend [API/readiness runbook](../../../mc-schematic-manager-server/docs/model-entities.md).
Verification: 90 checks passed, none failed/skipped: 7 new foundation/schema/error
checks, 15 real model/entity auth/HTTP/transaction cases (including independent
API-process project/tag deletion races), 8 Project foundation checks, 18 Project
API checks, 9 platform checks, 17 managed-tag regressions and 16 schematic/project
scope checks. Case-level runs used the explicit Node test files; isolated DB URI
guards limited destructive setup to disposable local databases. Syntax checks
passed for all 16 affected backend/test modules; CRLF-aware changed-file whitespace
and local documentation links passed. No frontend source changed, so frontend
build/lint/browser checks were not run. The disposable MongoDB instance was shut
down after verification.
No frontend source, application DB preparation, S3 objects, .env activation or
production deployment changed in M1. File DTO fields remain planned placeholders
until M3; file/copy capabilities remain disabled.

M2/local visibility (2026-12-14): Models & Entities leaves now appear in Library
and project navigation when the API capability and model read grant allow them.
Cards/rows, scoped search/kind/tags/sort/pagination, planned creation, canonical
detail, metadata editing, guarded deletion and owner-managed model grants are
implemented. Existing AppModal, confirmation, tag/destination controls, card and
input mixins and semantic colors are reused. Unknown creates keep their key/input;
edit conflicts preserve drafts and require an explicit revision reload. Model
login-return paths extend the existing safe allowlist. File controls remain hidden.

Verification: frontend build and focused new/shared-module ESLint pass (existing
bundle-size warnings remain). Three model contract checks and five existing Project
contract checks pass. Mock-backed browser checks pass: 21 new model cases, 63 Project
workspace cases, 36 asset-link/preview cases, and the existing Project cache suite.
Desktop/mobile cards and detail captures were visually inspected. These browser
checks use synthetic sessions, not live owner credentials. Authenticated live CRUD
acceptance remains for the user's testing; no test assets were created in the app DB.

At the user's request, the local ModelEntity collection/indexes were prepared via
`prepare:model-entities -- prepare --offline`, local `.env` now enables
`MODEL_ENTITIES_ENABLED=true`, and the API was restarted on port 3000. Startup
confirmed DB readiness. No existing assets were migrated; no S3 writes or production
deployment occurred. The frontend on port 5173 uses this local API. Direct test
entry is `/library/models-entities`; normal navigation exposes the same browser.

Remaining UI refinements: explicit restoration of list scroll position and draft
retention across arbitrary SPA route changes are not yet comprehensive. Closing a
dirty editor requires discard confirmation; uncertain creation intent survives
closing/reopening within the current session. M3+ file/recovery milestones remain
open and must not be inferred from planned-record UI availability.

## 9. Style guidance gaps to document

Existing style/modal guides cover cards, rows, fields, confirmations and navigation.
The implemented file-role list, selected-file split pane, bounded previews and
audio treatment now have a [dedicated guide](../styles/ENTITY_FILES.md). Remaining
interactive model rendering, thumbnails and replacement/unlink patterns still need
guide extensions when implemented. During M2/M4,
reuse existing semantic tokens and shared controls; record accepted new patterns
in a focused guide with desktop/mobile and interaction-state examples. This is
not a reason to invent a palette or redesign existing schematic components.


## Multi-file implementation follow-up (2026-12-14)

Implemented upload intent/status/stored retry/cancel APIs, bounded backend-mediated
multipart, SHA-256 verification, conditional private S3 storage, metadata manifests,
permission-checked signed access, DB-backed byte/count/worker reservations and
leased cleanup. Asset deletion guards file state and defers cleanup past issued
access/transfer leases. Every API process runs a bounded cleanup tick each minute;
failed cleanup retains rows and retry leases. Temporary crash remnants are cleaned
after one day, beyond bounded request/storage IO. No file/operation TTL is used.

UI supports multi-file drops/chooser into one asset, local PNG/text/OGG previews,
manual roles/export paths, sequential uploads, partial-failure retry, attached-file
role groups and authorized previews/downloads. Preview budgets: PNG 8 MiB/16 MP,
text 1 MiB, OGG 10 MiB; other formats preserve bytes with a download fallback.
The [file UI guide](../styles/ENTITY_FILES.md) records shared styles and known limits.

Storage acceptance used newly generated disposable keys only. Conditional writes,
checksums, unsigned 403/private access, signed bytes and a real browser fetch from
localhost passed; only acceptance keys were deleted. The runtime role returns 403
for a missing-key HEAD without ListBucket; initial writes therefore use conditional
PUT directly and verify HEAD after creation/412, without broadening IAM.

This delivers the requested creation/attachment slice, not every M3/M4 feature.
Shared attach-existing, replacement/unlink UI, generated thumbnails, ZIP/receipts,
collections, relations, personal state and copy remain pending. Only supported
file actions are advertised; no asset sharing/copy API is exposed. A saved file
currently belongs to its owning asset, and cleanup checks active references before
claiming deletion. Preserve these guards in rollback writers.

Local activation: new AssetFile/AssetOperation indexes were prepared with API
writers stopped. `ASSET_FILES_ENABLED=true` is enabled locally after successful
storage acceptance; the API was restarted. No existing assets were migrated and
no legacy S3 object/policy was modified. Actual test objects used freshly generated
IDs and were deleted afterward. Application owner sessions were not extracted.

Final verification: 23 full API/transaction cases plus five focused recovery cases
pass, covering 28 distinct API cases. The focused run followed a discovered and
fixed disconnect-before-multipart-listener race; interrupted receives now release
leases promptly. Seven backend foundation, 18 Project API and nine platform checks
also pass. Frontend build/scoped lint and three contract checks pass, as do 33
mocked model browser cases and 28 existing schematic global-drop cases. Tests cover
reload discovery/reselection, one asset per batch, original upload ID reuse, byte
checksums, storage failure, shared slot reservations, access permissions, deletion
races, canceled tombstones and signed URL grace. No final checks were skipped.
Desktop review and mobile saved-file layout were visually inspected. Browser API
cases use synthetic sessions; storage acceptance uses a real signed browser fetch.
The disposable MongoDB instance was stopped after verification.

Reload recovery: an edit-authorized actor can list only their own unfinished upload
intents through `GET /model-entities/:id/uploads`. Detail exposes stored-byte attach,
matching original-file reselection and cancel. These operations reauthorize actor,
live asset scope and revision. Binary file selections remain session-memory only;
after reload the user reselects missing local bytes, with SHA-256/size matching.

Tag removal verification: 7 backend foundation, 6 focused API, 17 schematic-tag,
3 frontend contract and 35 mocked browser checks pass (68 total, no skips).
Frontend build and scoped lint pass. The local API was restarted with tag-free
contracts. No stored asset or S3 bytes were modified by this correction; old
unused fields/indexes are inert and were not destructively migrated.


## Visual workspace follow-up

Per the user's later styling correction, image/name cards now use schematic overlay
Edit/Delete icons at bottom-left, rows/detail use schematic muted/danger icon
buttons, and standard secondary actions reuse the shared surface recipe. File
lists are flat, with role headings and repeated file counts removed. Native
pointer/keyboard resizing stores per-account pane proportions; narrow containers
stack. Search runs after 350 ms and shares its toolbar with original schematic
card/row toggles. A shared AnimatedModal fixes first-mount entry for all standard
form, upload, manage, confirmation, tags and selection dialogs, preserving reduced
motion and focus/busy guards. These decisions supersede earlier grouping/count UI
instructions in this plan. No new dependencies or backend changes are needed.

Verification: build and focused lint pass; 45 model/workspace browser checks, 63
Project browser checks, 28 schematic global-drop checks and shared desktop/mobile
modal regressions pass with mocked sessions/APIs. Three model contract checks pass.
Checks measure actual pane width changes, delete entry animation, reduced motion,
350 ms search without Enter, icon hit targets, mobile overflow and upload recovery.
Settled card/review/detail captures were visually inspected. No live DB/S3 writes
or backend restart occurred for this visual-only follow-up.


## Folder workspace follow-up

Latest UI decisions supersede the earlier flat-file and title-in-toolbar design:
asset title/divider sit above the left file tree. Back remains a chevron; both
asset/file delete controls are last and align at the right edge. Cancel discards
local drafts immediately, and modal Choose files spans the full width. Shared
schematic hover colors/glow apply to cards; action hover does not resize siblings.
Saved text previews use the remaining workspace, and fit/pixel PNG modes handle
tall images without extending the workspace.

Manual folder CRUD persists `folders` on each asset, including empty folders;
attachments retain their asset-relative `path`. Derived parents render as a nested
file tree. Context menus create folders/subfolders, add files into a directory,
move existing file paths, and remove empty folders. All writes use edit permission,
studio scope, library guards and expected revisions. Files and pending upload paths
block folder removal and path collisions. Moves leave object bytes and immutable
upload intents intact. Individual file deletion unlinks one attachment and queues
guarded cleanup after outstanding download leases. GitHub sync itself remains
unimplemented; future sync can reuse the relative-path contract.


Verification for this follow-up: frontend build and scoped lint pass; 58 workspace
and 18 folder browser checks pass with mocked APIs, including folder-targeted
multi-file drops, immediate draft cancellation, exact schematic hover colors/glow,
independent action hit areas, title/divider position, aligned delete controls,
long JSON scrolling, tall PNG fit and mobile layout. Seventeen isolated MongoDB
API tests cover folder/unlink mutations plus upload/access/recovery/cleanup
regressions; 16 backend foundation and three frontend contract checks also pass.
Desktop/mobile folder captures were visually inspected. The local API was restarted
and responds; the isolated test MongoDB was stopped. No new dependencies or data
migration were needed. GitHub sync remains future work.


## Single-request file loading and exact card actions

Latest card actions sit bottom-right, sharing the actual schematic
`card-image-action()` mixin and its hover/pressed animations. Different icons and
handlers retain the same surface, scale transitions and spacing; sibling actions
do not react to the hovered action.

Asset details fetch one multipart binary bundle of all originals on open. The
browser keeps a view-scoped Blob map for preview switching and individual download,
then clears it and revokes URLs on close/account change. The bundle checks live
read/download authorization, requested revision, original references, aggregate
limits, byte sizes and SHA-256; it streams with backpressure, bounded transfer time,
abort handling and cleanup leases. Partial/corrupt responses never publish a cache.
Explicit Retry reloads a failed bundle. Asset reopening/content changes refresh it.


Verification: build, TypeScript and scoped lint pass. Browser suites cover 61
workspace, 18 folder and 11 bundle-cache checks with mocked APIs; tests compare
actual schematic action hover/pressed styles and ensure preview/download switches
make zero additional API/storage requests. Four isolated API cases cover complete
bundles, auth/scope/revision/size checks, corrupt bytes and abort cleanup; abort
was rechecked after the early-disconnect guard. Disposable real S3 acceptance
includes the new server read path and confirms object cleanup. Local API restarted;
isolated MongoDB stopped. No dependencies, data migrations or bucket policy changes.


## Drag-and-drop file organization

Internal file rows can move between folder rows or to the asset root via its title,
empty tree area or a temporary root drop target. Nearest destination highlighting
uses shared accent tokens; the root target overlays available space without moving
folder rows. External multi-file drops still open upload review. Same-folder drops
are no-ops; permission, revision and path-collision guards remain server enforced.

Successful file moves update local path/revision metadata and reveal destination
ancestors. Both dragging and context-menu Move file preserve selection and cached
originals. Cache lifetime now tracks immutable attachment IDs/sizes, retaining bytes
through metadata-only moves rather than remounting/refetching the asset workspace.


## Folder input and root-drop feedback

Root file moves now highlight the whole list border, with no title highlight or
separate root drop bar. Folder-row targets retain their own highlighting.

OS directory drops and native Choose folder input preserve the imported root,
nested paths and file names. Directory enumeration drains every reader batch and
preserves empty directories. Review lists full paths and Included folders; folder
imports respect file/byte/folder limits and reject unsafe/conflicting paths before
staging. Missing folders are persisted through existing revision-guarded CRUD before
sequential uploads. Explicit retries reload current folders and skip confirmed
writes, so lost responses cannot duplicate the asset or its imported hierarchy.
Folder-only drops can create planned assets with empty folders. No backend API or
schema changes are required for these imports.


Verification: build, TypeScript and scoped lint pass; 24 recursive-import, 24 file-drag,
18 manual-folder and 61 workspace browser checks pass with mocked APIs. Import tests
exercise actual native directory input, nested and empty directory drops, multiple
reader batches, combined picker/drop review, imports into an existing folder,
response-loss retry, path/count/size rejection and mobile review width. Root-drop
and imported-hierarchy screenshots were visually reviewed. Existing backend folder
and upload APIs are reused; no service restart, dependency or migration is needed.


## Simplified import review and skipping duplicates

Latest import UI supersedes earlier metadata/role/path controls, full-width pickers
and Included folders summary. Existing-asset imports show a large resizable file
list/preview workspace with compact footer pickers, queued-file removal, skipped
status and Cancel/Upload. Asset metadata remains available in creation/edit forms.
Role inference/selection are deferred; new files use the neutral compatibility value,
and existing persisted metadata/upload intents remain intact for safe recovery.

Import filtering preserves the first staged path, reuses existing folders, skips
occupied file paths and continues new files without overwriting originals. Before
uploading, refresh live references; a path occupied concurrently is skipped at the
latest confirmed revision, while unrelated failures retain explicit retry. Entirely
duplicate selections are a no-op. File context menus now expose Delete file through
the existing per-file confirmation/unlink action, targeting the clicked file.


Verification: build, TypeScript and scoped lint pass. Mocked browser checks cover
61 workspace, 24 file-drag, 18 manual-folder, 24 recursive-import, 11 cached-bundle
and 14 compact-review cases. New review checks verify mixed duplicate/new imports,
repeated selections, entirely duplicate batches, revision conflicts from concurrent
path occupation, default neutral roles, large PNG preview, desktop/mobile footer
layout and deletion of an unselected context-menu target. Settled desktop/mobile
captures were visually inspected. Existing backend contracts are reused; no data
migration, dependency or API restart is required.


## File-manager operations and clipped import rows

Import filenames now use one-line ellipsis, native full-path titles and non-shrinking
rows with scrolling. File/folder context Edit renames paths; folder edits recursively
update descendants. Selection supports plain/Ctrl/Cmd/Shift/Ctrl+A and context Select,
plus Collapse all. Multi-selected files move by context destination or dragging,
delete after one confirmation, and download as one ZIP from cached original bytes.
Single-file context Download is available. The right preview no longer has trash.

New guarded routes are PATCH /model-entities/:id/folders for recursive rename and
POST /model-entities/:id/attachments/batch for atomic move/delete. They enforce edit
permission, live studio scope, expected revision, bounded unique IDs and path safety.
Collisions reject the entire batch. Deletes honor access leases and durable cleanup;
exact delete retries remain confirmed after cleanup. Folder rename refuses occupied
or pending destinations and keeps object bytes/upload intents intact. Metadata-only
changes update UI paths in place so cached previews are retained. JSZip reuses the
already installed package through a direct dependency declaration.


Verification: final build, TypeScript and scoped lint pass. Browser suites cover
22 new file-manager, 61 workspace, 24 file-drag, 18 manual-folder, 24 recursive-import,
14 compact-review and 11 cached-bundle checks (174 total). New cases verify Shift/
Ctrl/Cmd/context selection, root single move, recursive folder edit, grouped drag,
batch move/delete, exact ZIP paths/bytes, read-only menus and non-overlapping clipped
import rows. Eight isolated API cases cover new atomic operations and existing
folder/unlink behavior, including collision rollback, pending destinations, leases
and delete replay after cleanup. Updated local API was restarted and responds;
isolated test MongoDB was stopped. No stored asset migration or index changes.


## Folder selection

Folder rows now participate in Ctrl/Cmd toggles, Shift ranges, Ctrl/Cmd+Shift ranges,
Select all and context Select. Modified folder clicks preserve expansion. Clear
selection has the shared SquareOff icon. Mixed selections support drag/context moves,
confirmed deletion and cached ZIP download, including nested and empty folders.
Ancestor/descendant selections are deduplicated; moves preserve tree structure and
update selection paths without refetching originals. Empty-folder deletion also
updates metadata in place. The batch API accepts optional folder roots alongside
file IDs and validates the entire selection in one guarded transaction.

Verification: build, TypeScript and scoped lint pass. Browser checks pass for folder
selection (18), file-manager operations (22), workspace (61), manual folders (18)
and file dragging (24). Four isolated API cases cover existing file batches and
mixed/empty-folder moves/deletes, pending uploads, collisions and permission guards.
The updated local API was restarted; isolated test MongoDB was stopped. No migration.
