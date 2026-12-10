# Minecraft Schematic Manager — Application Overhaul

## Objective

Improve the application's overall usability, organization and efficiency for everyday Minecraft building workflows.

The application should feel like a modern visual asset library and file explorer rather than an administration panel. Builders should be able to easily navigate collections, discover reusable assets, retrieve schematics and contribute new assets with minimal manual effort.

Build upon the existing frontend and backend functionality. Inspect the current implementation before making architectural decisions.

Implement the tag data model, management page, and existing data-entry integrations first. The reviewed [tag implementation plan](../../mc-schematic-manager-server/docs/plans/studio-tags.md) defines this first implementation phase; its [adversarial review](../../mc-schematic-manager-server/docs/plans/studio-tags-adversarial-review.md) records the required safeguards and verification.

## Follow-up status — 2026-12-10

**Implemented locally:** [Background batch uploads](plans/background-batch-uploads.md) now run from the app shell with hidden rendering, navbar progress before the bell, a closable nonmodal progress panel and retained session review. Navigation and closing progress leave the queue running. Completion notifications offer Review uploads. All eight [adversarial findings](plans/background-batch-uploads-adversarial-review.md) have implementation resolutions, including edit/upload request coordination, interaction-safe refresh, honest unconfirmed-save counts, bounded resources and immediate session invalidation.

**Implemented review upgrade:** [Batch upload review](plans/batch-upload-review.md) now uses one compact two-pane modal: Uploaded/Failed lists, selected-only 3D preview and editable details, Previous/Next, explicit failed-item retry, staged deletion/Undo, and Finish committing dirty existing records. Drafts survive closing and navigation; saves continue when closed, with durable navbar progress and partial-failure recovery. Successful initial uploads are already saved; Finish does not reupload them.

**Review usability follow-up:** tags/collections reuse the visible upload-page fields; result groups collapse independently and use colored status text; deletion marks use normal buttons. Completed navbar clicks open review directly, while active uploads use the progress panel. Completion popups show aligned counts and a separate action. Successful Finish removes that batch from the navbar; the control disappears once no batches remain. Failed review saves keep drafts/results for recovery.

**Review-plan audit:** [Eleven findings](plans/batch-upload-review-adversarial-review.md) now have local implementation resolutions: FIFO execution identity/progress, versioned guarded PATCH/DELETE with capability negotiation, studio-scoped memberships, atomic per-item updates, unknown-outcome recovery, closable commit progress, personal-view refresh, bounded retry resources and plain-text name round-tripping. Build, changed-module lint, review/queue/refresh/network units, 46 review browser checks, existing batch/background/selection/metadata regressions and isolated DB guard/personal-write tests passed. Backend restart/deployment is required to enable new review mutations; no migration is required. No deployment or live-provider assessment was performed.

**Upload failure follow-up:** the local `OPENAI_SCHEMATIC_MODEL=gpt-4o-mini` override took precedence over `OPENAI_MODEL=gpt-6-luna`; the schematic-specific override is now Luna too. A read-only provider lookup confirms this key can access `gpt-6-luna`, but does not establish successful image generation or resolved rate limits. Backend throttling now forwards provider Retry-After seconds/date (or retry-after-ms), with a 60-second fallback; new safe diagnostics include request/token limits. Confirmed `SCHEMATIC_DUPLICATE` responses terminate without retry, and retry text has its own progress row. Backend restart is required to pick up model configuration and handler changes.

- Batch uploads now run sequentially from Library/collection drops and multi-file selection/drop on the upload page/modal. Each file gets at most two attempts: one initial attempt and one retry. A second failure is listed while later files continue; successful saves are retained. Save retries reuse generated details/thumbnail payloads. Known uncertain-save IDs are checked before repeating a write. Generation rate limits honor `Retry-After` (with a conservative fallback); backend CORS now exposes that header.
- Successful batch items save automatically, then offer two-pane end-of-batch review. Completion reports uploaded, failed, unconfirmed and unprocessed counts with per-file reasons. Initial transient failures get one automatic retry; confirmed duplicates and permanent validation/configuration failures stop immediately. Explicit review Retry schedules one new FIFO attempt while preserving cooldowns. Stop after current file finishes its whole attempt without another retry and cancels pending work present at that action; later work remains unaffected. Account/logout/credential changes stop processing. Queue state and review drafts survive SPA navigation within the current authenticated session; reload/tab closure discards unfinished work. AI failures or missing valid tags cannot bypass existing upload validation.

- AI capture budget follow-up: upload-page and global-drop modal layouts previously produced different image sizes (440×278 versus 744×744 in the same 985px/DPR-1 browser comparison). AI captures now have a 512px maximum edge across all entry points, limiting modal/display-dependent image input; saved thumbnails retain their original capture resolution. Browser regressions cover page, Library drop and collection drop, exactly one generation request per file, three bounded views and camera preservation. Live-provider rate-limit resolution has not been independently verified.

- Global Library file drops open the existing single-file review modal with the dropped `.schem`/`.schematic` already selected. Drops while browsing a regular collection preselect that collection, and the user can remove/change it before saving. Library and personal views start without a collection. This user-approved behavior supersedes the earlier no-implicit-assignment direction. Existing asset drags and open dialogs retain their own handlers; folders and unsupported single-file drops are rejected without replacing drafts. Multi-file drops use the batch workflow above.

- Direct asset URLs now open the existing 3D preview at `/library/schematics/:schematicId`. Copy link is available in card menus, row actions and the preview. Back/Forward preserves an originating Library/collection workspace; direct links return to Library on close and survive login.
- The 3D preview now offers permission-gated **Get schematic**, using the existing FAWE clipboard and successful-retrieval recording flow without closing the preview.
- Existing schematic descriptions can now be edited or cleared in the edit modal; failed saves preserve the draft.
- Favorites/Frequently Used implementation is complete. The user reports it works correctly; previous rollout/acceptance wording recorded limits of the earlier audit, not known missing code. Production deployment was not independently checked here and is not an outstanding feature implementation task.
- The user accepts current AI upload quality. No further live-provider quality assessment is requested.

**Follow-up verification:** production build; 36 mocked desktop/mobile asset-link, preview-retrieval and description browser checks (including login and expired sessions); existing preview-cache and selection browser regressions; personal/retrieval, metadata-draft, Library and selection unit suites; and `git diff --check` passed. Focused lint passed for routing/link/auth/store/card/row/collection changes. The renderer modal, schematic editor and Browse Schematics retain their pre-existing hook lint findings, confirmed against HEAD. No deployment or live-provider assessment was performed.

**Batch follow-up verification:** production build, focused lint, 9 batch pipeline unit cases, 20 mocked batch browser checks and 28 single-file drop browser checks passed, along with existing AI upload page/modal browser checks and metadata/personal/retrieval/preview unit suites. Batch checks cover exactly one retry, continued processing after permanent save/generation failures, cached preparation on save retry, collection payloads, mobile multi-selection, review access, cancellation and known uncertain-save recovery. Backend syntax and whitespace checks passed; no live-provider batch or deployment acceptance was performed.

**Background follow-up verification:** production build, focused queue/integration lint, queue/network/pipeline/personal/retrieval/preview unit suites, 25 new background browser checks, 20 adapted batch browser checks, and existing selection/AI metadata browser regressions passed. The Upload page retains a pre-existing hook lint finding. Checks cover navigation, append with independent destinations, hidden real-canvas rendering, nonmodal progress, copy during processing, mobile fit, retained review/edit, retry preparation reuse and oversize preflight before file reads. Backend syntax and whitespace checks passed. Restart the API to activate upload capabilities and lean metadata reads; older APIs use a conservative 10 MiB fallback. No live-provider calls or deployment were performed.

**Global-drop verification:** production build, focused Library/upload-modal lint, 30 mocked desktop/mobile browser checks, existing AI/manual upload and asset-selection/drag browser regressions, metadata-draft and Library unit suites, and `git diff --check` passed. Checks include explicit save, failed-upload draft retention, editable collection defaults and submission when collection options fail to load.

## Implementation status — 2026-12-08 (historical audit; follow-up above supersedes resolved gaps)

Audited against the current frontend and sibling backend workspace, including uncommitted changes. **Implemented means present locally; deployment and live OpenAI output quality were not verified in this audit.** Phases 1–2 are complete; Phase 3 is partial; Phase 4 is pending; Phase 5 is substantially implemented for single-file uploads.

| Area | Implemented locally | Still required |
| --- | --- | --- |
| Library structure (1.1–1.6) | Unified Library, nested collections, persistent desktop/mobile sidebar, breadcrumbs, collection history, account/studio-scoped last location. | No remaining foundation work identified. |
| Cards and menus (2.1–2.2) | Thumbnail-first cards, click-to-copy, isolated 3D preview, card right-click/keyboard menu plus a touch-visible ⋯ button beside the bottom-right 3D preview, with edit/download/delete/membership actions and confirmations. Capability-gated visible favorite stars on cards/rows. Rows retain their existing direct action buttons. | Personal-feature activation and rollout acceptance. Row menus are intentionally omitted per the 2026-12-07 direction; existing row buttons already expose actions. |
| Everyday actions (3.1–3.5) | One-click FAWE copy in cards/rows with success feedback; schematic transfers to sidebar collections; collection navigation history. | Global library file drops; shareable asset routes and asset history. Collection drops move by default; Alt/Option-drop or explicit Add preserves source membership. |
| Single-file upload (4.1–4.8) | File-first page/modal; automatic framing; current-view thumbnail captured at save unless a custom image is supplied; three automatic AI views; editable generated name/description/managed tags; retry/manual fallback. | End-to-end quality assessment with live provider remains unverified here. Description editing after save is absent from the schematic edit form. |
| Batch upload (4.9) | Existing single-file upload paths reused. | Multi-file selection/drop, per-file review, sequential submission and partial-success handling. |
| Managed tags (5.1–5.6) | Studio vocabulary, starter tags, owner management, stable IDs, migrated assignments, AI restricted to existing studio tags. | Frequently used tag suggestions (5.4). |
| Smart collections (6.1–6.2) | Nested regular collections and stored descriptions provide foundations. | Default tag-rule folders; AI-assisted subcollection organization remains deferred. |
| Personal productivity (7.1–7.3) | Backend storage/readiness, guarded mutations/cleanup, scoped ranked queries, bounded metadata refresh and page enrichment; frontend personal routes/sidebar, visible favorite stars, shared session-scoped state and nonblocking successful-copy acknowledgment (through 2026-12-08). Local API enabled after DB/index readiness checks (2026-12-08). | Production rollout and authenticated browser acceptance. |
| Technical metadata (8.1–8.2) | Original filename and content hash exist; renderer reads schematic data for preview. | Extract/store/show dimensions, file size, format and Minecraft data version; update when replacing files. AI text generation does not implement these requirements. |

### Implemented follow-ups

- Sidebar collection menus, targeted edit/upload/manage/create actions, Expand all / Collapse all / Reveal current collection, alphabetical/manual sibling ordering and folder reparenting. See the [implemented sidebar plan](plans/library-sidebar-actions-and-ordering.md) and [review](plans/library-sidebar-actions-and-ordering-adversarial-review.md).
- Direct single-item and selected-batch schematic transfers, explicit Add, Alt/Option-add, selection toolbar and 400ms hold selection. Default collection-to-collection drag moves only the source membership; other memberships and underlying files remain intact. This later [sidebar plan](plans/library-sidebar-actions-and-ordering.md) supersedes the original add-only drag behavior in 3.3.
- Shared modal/close controls, consistent typography/buttons/surfaces, upload page/modal layout and active-filter clearing. Read [STYLE_REFERENCE.md](STYLE_REFERENCE.md) before UI changes.
- Texture-atlas seam and canvas-readback/cache repairs; original image bytes preserved with a neutral BlurHash fallback. Existing corrupt stored images still require their original image to be reselected.
- Optional persisted descriptions and upload-page/modal description entry; AI fills only empty fields and preserves manual input, including edits made during generation. Existing schematic edit form still lacks a description field.

### Evidence and verification

Primary implementation references:

- Library/navigation/organization: [Library.tsx](../src/pages/library/Library.tsx), [LibrarySidebar.tsx](../src/pages/library/LibrarySidebar.tsx), [SchematicDragProvider.tsx](../src/pages/library/SchematicDragProvider.tsx), [library_store.ts](../src/store/library_store.ts).
- Cards, menus and copy feedback: [SchematicCard.tsx](../src/pages/browse_schematics/components/SchematicCard.tsx), [SchematicRow.tsx](../src/pages/browse_schematics/components/SchematicRow.tsx), [copy/download helpers](../src/pages/browse_schematics/components/methods/schematic-card-methods.ts).
- Upload and AI: [UploadSchematic.tsx](../src/pages/upload_schematics/UploadSchematic.tsx), [CreateSchematicModal.tsx](../src/pages/collections/components/collection_details/CreateSchematicModal.tsx), [useSchematicMetadata.ts](../src/pages/upload_schematics/useSchematicMetadata.ts), [camera captures](../src/components/schematicRendererInline/capture-preview-views.ts), [scoped metadata endpoint](../../mc-schematic-manager-server/controllers/schematics/methods/generateMetadata.js), [backend generation/validation](../../mc-schematic-manager-server/utils/schematicMetadata.js).
- Remaining gaps checked against [frontend routes](../src/App.tsx), [schematic model](../../mc-schematic-manager-server/models/schematic.js), upload inputs and the schematic edit form. The `/edit-schematic/:id` route is a placeholder, not a shareable asset viewer.

**Checks rerun for this audit:** frontend `npm run test:metadata` passed all 5 draft-preservation tests; backend `npm run test:metadata` passed all 15 generation/validation/handler tests with mocked provider calls. `git diff --check` passed. Browser suites, production build, deployment and live-provider calls were not rerun during the initial documentation-only audit. The subsequent card-menu implementation is verified separately below.

**Card-menu follow-up checks (2026-12-07):** production build, focused ESLint and 14 selection unit tests passed. `node tests/schematic-context-menu-browser.cjs` passed mocked desktop/mobile checks for matching bottom-right placement/style, keyboard/focus, correct target, confirmations, permission changes and no accidental copy; it also checks that rows have no extra menu. The existing `npm run test:selection:browser` regression suite passed after the final card-only change, covering copy cancellation, selection, dragging, confirmations and mouse/touch hold behavior. Input-capability visibility follow-up: build and updated browser suite passed. Mouse/hybrid CSS media branches were simulated because headless Chromium reports no physical pointer; touch used native browser emulation at narrow and wide widths.

**Personal-view follow-up checks (2026-12-08):** 16 personal unit tests and 36 mocked desktop/mobile browser checks passed, plus existing Library/collection-summary/selection/tag/membership unit suites and Library/selection browser regressions. Production build and focused ESLint passed; two existing `BrowseSchematics.tsx` effect lint errors remain. Checks cover desired-state writes, revision/generation races, session isolation, unsupported APIs, view restoration, focus, selection/drag/dialog locks and unknown-outcome reconciliation. Clipboard recording, full refresh coordination and live rollout acceptance remain pending; see the [implementation plan](plans/favorites-and-frequently-used.md).

**Successful-copy follow-up checks (2026-12-08):** 28 new recording unit tests, the existing 16 personal unit tests, 22 new mocked recording browser checks, 36 existing personal browser checks and selection browser regressions passed. Production build and changed-module ESLint passed. Copy completion now dispatches bounded background acknowledgment with captured credentials; route/selection cancellation after clipboard completion does not lose recording. Failed/empty/canceled pre-copy actions never record, missing receipts keep copy usable, retries do not hold busy state, and recording cannot redirect/clear auth or rerank the current page. Reload drops pending in-memory retries. Remaining refresh coordination and production rollout acceptance are still pending; gate remains off.

**Refresh coordination follow-up (2026-12-08):** all six code steps are implemented locally. Focus refresh coalesces, Frequently Used reconciles visible IDs without reranking, edits avoid tree reads, and deleted/unavailable assets leave personal caches and selection targets. Verified 21 personal/coordinator and 28 recording unit tests, Library/summary/selection unit regressions, refresh browser checks, 36 personal and 22 recording browser checks, selection browser regressions, production build and focused lint. Backend bounded-ID query checks passed; 12 DB integration cases skipped without an isolated test DB. Activation and real cache/CORS/clipboard acceptance remain outstanding; the gate stays off.

Earlier recorded verification remains historical: Phase 2 build/unit/browser checks, isolated backend hierarchy/membership/tag checks, sidebar ordering/drag browser checks, and preview/image regressions. Their original counts are not current-suite totals. Existing global lint debt remains separate.

The earlier configured-DB audits recorded 70 migrated tags, 31 schematics and 10 collections; the description backfill recorded zero missing/invalid descriptions across 31 schematics. Those audits were not rerun for this documentation update. Do not rerun migrations without a concrete need. See the [tag runbook](../../mc-schematic-manager-server/docs/studio-tags.md), [hierarchy runbook](../../mc-schematic-manager-server/docs/collection-hierarchy.md), and [description runbook](../../mc-schematic-manager-server/docs/schematic-descriptions.md). Other databases require their own audited cutover. Update every API writer before remote hierarchy/ordering rollout.

### Remaining implementation checklist

Current stopping point (2026-12-08): Favorites/Frequently Used steps 1–6 implemented locally, including backend services, frontend routes/sidebar/stars, copy acknowledgment and reason-specific refresh coordination. Local activation completed after verified DB/index preparation and API restart. Production deployment and authenticated browser acceptance remain. Direct asset links remain separate work.

- [x] Add capability-gated favorite stars on cards/rows (2.1); card menu access is complete (2.2).
- [x] Shareable schematic routes and asset back/forward navigation (3.4–3.5).
- [x] Personal views (7.1–7.3): implementation and local activation complete; user reports working correctly.
- [ ] Frequently used tag suggestions (5.4).
- [ ] Default smart collections with explicit tag rules (6.1).
- [x] Library-wide single-file drops, with editable current-collection preselection (3.2).
- [x] Multi-file upload/review, sequential processing, one retry per failed file and partial-success behavior (4.9).
- [ ] Stored/displayed dimensions and technical file metadata (8.1–8.2).
- [x] Description editing for existing schematics, completing the manual-correction lifecycle (4.5).
- [ ] Separately plan AI-assisted subcollection organization (6.2, deferred).

## 1. Application structure and navigation

### 1.1 Unified Asset Library — Complete

Combine the existing Schematics and Collections pages into a unified library workspace. Users should be able to browse schematics and navigate collections without switching between separate application sections.

### 1.2 Collections-first navigation — Complete

Make collections the primary method of organizing and exploring assets. The interface should prioritize browsing collections and their contents while preserving access to the general schematic library.

### 1.3 Persistent folder sidebar — Complete

Introduce a persistent sidebar displaying collections in a folder-like structure. Users should be able to switch between collections directly from the library workspace.

### 1.4 Nested collections — Complete

Allow collections to contain subcollections, creating a folder hierarchy similar to a traditional file explorer. Preserve the ability for a single schematic to belong to multiple collections without duplicating its file.

### 1.5 Breadcrumb navigation — Complete

Display the current collection hierarchy above the asset browser. Allow users to navigate directly to parent collections through the breadcrumbs.

### 1.6 Remember last opened collection — Complete

Remember the collection the user last visited and restore it when they return to the application. Handle deleted or inaccessible collections gracefully.

## 2. Asset browsing and interface

### 2.1 Redesign schematic cards — Partial

**Status detail:** card layout and retrieval action redesigned; visible favorite stars are implemented locally behind capability support. Personal-feature refresh/recording acceptance and rollout remain pending.

Redesign schematic cards to prioritize thumbnails, asset names and essential actions. Reduce unnecessary buttons and visual clutter, allowing users to browse assets more comfortably.

Keep schematic retrieval and favoriting easily accessible.

### 2.2 Right-click context menus — Complete (cards)

**Status detail:** cards support right-click, keyboard, and a touch-visible ⋯ button immediately left of the bottom-right 3D preview button. Both buttons share the same appearance. Menu opening leaves items unhighlighted until hover or explicit arrow-key navigation. Hide ⋯ for hover-capable fine pointers; retain it whenever a coarse pointer is available, including touch-capable PCs. Visibility follows input capabilities rather than screen width or OS. Per the 2026-12-07 direction, rows keep their existing direct action buttons and have no extra menu.

Introduce context menus for schematic actions such as editing, downloading, deleting and managing collection membership.

Provide a visible menu button on cards as an alternative to right-clicking. Keep existing direct buttons on rows instead of adding a second action menu. Preserve existing functionality and deletion confirmations.

## 3. Everyday interactions and efficiency

### 3.1 One-click FAWE command copying — Complete

Keep copying the schematic's FAWE load command as an immediately accessible primary action. Provide clear confirmation when the command has been successfully copied.

Retrieving a schematic should require as little interaction as possible.

### 3.2 Global drag-and-drop upload — Complete (single file)

Allow users to drop schematic files directly into the library workspace to initiate uploading, without first navigating to the upload page or opening the upload modal.

### 3.3 Drag assets into collections — Implemented with revised transfer behavior

**Current behavior:** root Library drops add membership. Drops from a collection move its source membership; Alt/Option-drop and explicit Add to collection preserve it. Other memberships/files are preserved. This follows the later approved sidebar plan linked above.

Allow users to drag existing schematic cards or rows onto collections in the folder sidebar.

The original add-only requirement was superseded by the sidebar transfer plan: Library drops add; collection drops move the source membership; Alt/Option-drop and explicit Add retain it. Preserve all unrelated memberships and never duplicate the underlying file.

### 3.4 Direct asset links — Complete

Give individual schematics shareable URLs. Coworkers should be able to open a shared link and directly access the corresponding schematic, subject to existing studio access restrictions.

### 3.5 Back and forward navigation — Complete

**Status detail:** collection and asset-preview history work. Closing a preview opened within the app returns to the preserved workspace; closing a directly opened asset returns to Library.

Support browser back and forward navigation when moving between collections and opening assets. Navigation should behave naturally, similarly to a file explorer.

## 4. Upload workflow and automation

### 4.1 Redesigned upload workflow — Complete for single files

Simplify the upload process around the following workflow:

**Drop or select schematic → Automatically generate information → Review → Save.**

Minimize required manual interaction while keeping generated information editable.

### 4.2 Automatic thumbnail generation — Complete — captured at save

**Status detail:** preview frames automatically on load. Saving captures the current rendered view when no custom image is supplied; no separate image is required on successful capture.

Use the existing 3D schematic renderer to automatically generate a thumbnail when a schematic is selected for upload.

Automatically position and frame the camera so that the schematic is clearly visible. A separate manually provided image should no longer be necessary when automatic rendering succeeds.

### 4.3 Custom camera thumbnail capture — Complete — current view at save

**Status detail:** users adjust orbit/zoom before saving; save captures that view. There is no separate capture-button workflow.

Allow users to rotate, reposition and zoom the existing 3D preview and capture the current camera view as the schematic's thumbnail.

### 4.4 Optional custom thumbnail upload — Complete

Preserve the ability to upload a custom screenshot or image instead of using the automatically generated thumbnail.

### 4.5 AI name and description generation — Partial — generation complete; existing-asset description editing pending

Use AI to analyze the schematic's rendered appearance and suggest an appropriate, descriptive name.

Automatically populate the name field while allowing the user to modify it before saving.

Also generate a concise plain-text description of the schematic's visible contents and purpose. Persist it as `Schematic.description`, alongside the name and managed tags, and allow manual correction. The description is optional; AI availability must not be required to save or use a schematic.

**Current implementation:** optional plain-text `description` has an empty-string default and a 5,000-character storage limit. Upload/edit APIs accept it; older clients that omit it preserve saved text. Upload page/modal provide editable name, description and tags, populated automatically after preview readiness. Generated descriptions are capped at 200 characters; suggestions fill empty fields only. The existing schematic edit form has no description input yet. No automatic organization is implemented.

### 4.6 AI tag suggestions — Complete

Use AI to identify appropriate tags based on the schematic's appearance.

Provide the AI with the studio's predefined tags and allow it to select relevant tags from that vocabulary.

### 4.7 Automatic multi-angle AI captures — Complete

**Status detail:** three framed JPEG views use a cloned camera; visible frame is restored and user-selected thumbnail remains separate.

Automatically capture several different camera angles of the schematic and provide them to the AI for analysis.

These captures should happen without requiring the user to manually rotate the schematic or take screenshots. They should not overwrite the user's selected thumbnail.

Reuse the existing OpenAI backend integration where appropriate.

### 4.8 Manual overrides and AI fallback — Complete for single files

All automatically populated fields must remain editable.

If AI analysis fails, users must still be able to manually enter a name and optional description, select tags and upload the schematic. If thumbnail generation fails, users should be able to provide a custom image.

AI availability must not become a requirement for uploading.

### 4.9 Batch uploads — Complete

Allow users to select or drop multiple schematic files in a single upload operation.

Apply automatic thumbnail and AI metadata generation to each schematic individually. Batch items save automatically when valid, then users can review/edit successful uploads at the end. Retry each failed file once; after the second failure continue to the next item and include the file and reason in the final report.

Respect the existing backend upload concurrency restrictions. Preserve successfully uploaded assets if another file fails.

Uploads run in a session-scoped app-level queue. Users can navigate, close progress and add later batches with independent destination snapshots. The navbar shows progress; completion offers review without opening it automatically. Reload/tab closure stops unfinished work. See the [implemented background-upload plan](plans/background-batch-uploads.md).

## 5. Tag system overhaul

### 5.1 Predefined studio tags — Complete

Replace unrestricted tag entry with a controlled, studio-wide vocabulary.

Store tags as studio-owned `Tag` records with stable IDs and case-insensitive name uniqueness within each studio. Schematics and collections reference those IDs; renaming a tag must preserve its assignments.

Builders should select from existing tags when uploading or editing schematics and collections rather than freely creating new tags during these workflows. Enforce this rule in the backend as well as the forms.

Tags should remain flat and simple, without introducing tag groups or hierarchical relationships.

### 5.2 Default starter tag library — Complete

Provide a curated initial set of commonly useful Minecraft building tags when a studio is initialized.

Example tags:

- Building, House, Castle, Tower, Bridge
- Tree, Bush, Rock, Terrain
- Decoration, Furniture, Interior, Exterior
- Vehicle, Ship, Organic, Statue
- Medieval, Fantasy, Modern, Sci-fi
- Forest, Desert, Snow, Tropical
- Pirate, Halloween, Christmas

The list above is the implemented 28-tag starter vocabulary.

Seed this vocabulary once when a new studio is created. Existing studios retain their migrated vocabulary; do not add defaults automatically to existing studios or recreate deliberately deleted tags.

### 5.3 Centralized tag management — Complete

Introduce a dedicated settings interface where the studio's predefined tag vocabulary can be managed.

Allow studio owners to create, list, rename, and delete tags at `/settings/tags`, using the existing owner role. Studio members can view and select the vocabulary through their permitted workflows.

Reject deletion while any schematic or collection references the tag. Do not detach assignments or delete assets automatically. Coordinate assignment and deletion at the database level so a concurrent upload cannot create a dangling reference. Renaming changes only the display name and preserves the ID.

When smart collections are implemented, references from their rules also count as usage and must prevent tag deletion.

Use the shared schematic-item deletion confirmation component for tag removal. Keep backend rejection messages visible inside it; failed saves retain the selection. The settings page uses the same visual tokens and row action styles as Browse Schematics, with only the list scrolling.

### 5.4 Suggested and frequently used tags — Pending

Make frequently used studio tags readily accessible during schematic uploads and editing.

Reduce the amount of manual searching required when assigning common tags.

### 5.5 Restrict AI to existing tags — Complete

**Status detail:** server resolves exact allowed tag labels to studio IDs, filters invalid suggestions and revalidates IDs before responding. AI never creates tags.

AI-generated tag suggestions must only reference valid tags from the studio's predefined vocabulary.

Validate suggestions against the available tags. AI must not automatically create new tags or introduce inconsistent variations.

### 5.6 Existing tag migration and integration — Complete

Create Tag records for existing schematic tags, collection tags, and the legacy owner tag vocabulary, then link existing assets through tag IDs. Preserve original string fields during cutover. Case/whitespace equivalents may share an ID under the existing case-insensitive identity rule; do not merge synonyms or distinct words.

Use an audited, resumable one-time migration with verification and a documented cutover/rollback procedure. Do not run migration automatically on application startup. Preserve asset IDs, files, images, collection memberships, and timestamps.

Update every active upload/edit path, tag filter, search query, and label response to use the managed vocabulary. Allow collections to have no tags; keep the current requirement of at least one tag for schematic uploads and edits. Keep forms and drafts intact when vocabulary loading or a save fails.

## 6. Smart collections

### 6.1 Default smart collections — Pending

Introduce built-in collections that automatically display assets matching predefined tag rules.

Examples:

- Buildings
- Trees
- Decorations
- Terrain
- Organics
- Vehicles
- Furniture

These collections are essentially predefined tag filters presented as convenient navigation destinations.

Assets should automatically appear in the relevant smart collections based on their assigned tags. No manual membership management or file duplication should be necessary.

Users should not need to maintain these collections manually.

### 6.2 AI-assisted organization into subcollections — Deferred

Later, use each schematic's name, managed tags, and stored description to organize assets already inside a selected collection. For example, a map collection could gain Vegetation, Decorations, and Buildings subcollections with the relevant schematics assigned to them.

Automatic child-collection creation and assignment are future work. Description storage and upload-time AI metadata are now implemented; the organizer remains deferred. Reuse existing schematic IDs/files and preserve memberships outside the selected collection. Decide the detailed grouping and assignment workflow when that feature is planned.

## 7. Personal productivity

Implementation started 2026-12-07: [Favorites and Frequently Used implementation plan](plans/favorites-and-frequently-used.md). Steps 1–6 now include backend storage/readiness, guarded writes/cleanup, ranked personal queries, bounded metadata refresh, page enrichment, frontend routes/sidebar/stars with shared session-scoped state and best-effort acknowledgment after successful clipboard writes. Enabled/ready backends advertise versioned capabilities; the deployment gate remains off. Reason-specific refresh/selection coordination is implemented; activation and production acceptance remain. The [adversarial review](plans/favorites-and-frequently-used-adversarial-review.md) records planning resolutions, not completed feature acceptance. Confirmed: personal sidebar views, lifetime copy ranking with latest recorded-copy tie-break, and visible favorite stars on cards/rows.

### 7.1 Favorites — Implemented locally; activation/rollout pending

Allow individual users to mark and unmark schematics as favorites.

Favorites should be personal to each account and should not modify the schematic's shared collection memberships.

### 7.2 Favorites system folder — Implemented locally; activation/rollout pending

Provide a dedicated Favorites entry in the library sidebar, displaying all schematics favorited by the current user.

### 7.3 Frequently used schematics — Implemented locally; activation/rollout pending

Track how frequently each user successfully retrieves a schematic through the FAWE command-copying action.

Provide a convenient Frequently Used entry in the library, displaying the user's most frequently retrieved assets.

This represents retrieval frequency, not confirmed placement inside Minecraft. Do not introduce a separate usage history or studio analytics dashboard.

## 8. Automatic schematic metadata

### 8.1 Basic schematic dimensions — Pending

Automatically extract and store the schematic's width, height and depth in blocks.

Display this information where appropriate when inspecting or editing an asset. Update it whenever the underlying schematic file is replaced.

### 8.2 File information — Pending

Automatically extract and display basic technical file information, including:

- File size
- Schematic format
- Minecraft data version, where available

Use the actual schematic data rather than AI-generated estimates. Unsupported or unavailable metadata should be handled gracefully.

Do not introduce advanced metadata-based filtering at this stage.

---

## 9. Scope boundaries and implementation considerations

The selected functionality above defines the scope of this overhaul. Do not introduce additional product features without approval.

The following considerations resolve dependencies between selected and excluded functionality:

- **Batch uploads (updated 2026-12-10):** Reuse existing upload infrastructure with a sequential in-app background queue, one retry per file, nonmodal navbar progress and retained review. Persisted/server-side jobs and folder importing remain outside scope.
- **Existing tags:** Perform the one-time additive migration in section 5.6, preserving existing assignments and original string fields. A user-facing migration feature, destructive cleanup, semantic merging, and forced manual retagging remain outside scope.
- **Smart collections:** Because tags are flat rather than hierarchical, define each default smart collection using appropriate explicit tag-matching rules.
- **Drag-and-drop uploads (updated 2026-12-10):** Dropping a schematic while a regular collection is open preselects that collection in the upload review. Users may remove/change it before saving. Library and personal views do not preselect a collection.
- **Drag-and-drop organization:** Support adding schematics to regular collections. Smart collections are rule-based and should not accept manual membership changes.
- **Existing previews:** Preserve the current interactive 3D preview functionality. A new inspector panel, integrated browser preview or fullscreen viewer is not required.
- **Existing library access:** Preserve access to all existing schematics within the unified workspace without requiring a new All Assets system folder.
- **Tag management permissions:** Owners manage the vocabulary; members select tags through existing permitted workflows. Reuse the existing account and studio authorization model without a separate tag permission system.
- **Existing functionality:** Features that are not selected for improvement should remain functional. Being outside scope does not mean existing functionality should be removed.

## 10. Out of scope

The following features are intentionally excluded from the current overhaul:

- Personalized landing page and pinned collections
- Resizable sidebar and adjustable thumbnail sizes
- New asset inspector and fullscreen preview interfaces
- General visual theme redesign
- Keyboard shortcut system
- Multi-selection and bulk metadata editing
- Automatic collection covers
- Folder imports and persisted/server-side background upload queues
- Filename-based automatic naming
- Grouped or hierarchical tags
- Tag aliases, semantic tag merging and request workflows
- Custom smart collections and saved searches
- Additional collection counts and advanced filtering
- Recently viewed and recently used history
- Advanced block statistics and material extraction
- Asset families, variants, kits and sheet extraction
- Minecraft server integration
- Bedrock format support and conversion
- Natural language search and visual similarity search
- Reference libraries and block palette libraries
- Project management and asset request systems
- Discord integration and desktop companion applications
- Studio-wide usage analytics
- Unrelated infrastructure refactoring

Basic validation, existing access restrictions and compatibility with existing data should still be maintained as part of normal implementation.

## 11. Suggested implementation order

### Phase 1 — Tags and data entry — Complete

- [x] Studio-owned Tag model and stable asset references
- [x] Scoped CRUD API and owner-managed settings page
- [x] Existing tag audit, additive migration, and verified assignments
- [x] Default starter vocabulary for new studios
- [x] Predefined tag selection in all existing upload and edit forms
- [x] ID-based tag filters, name search, and current label resolution
- [x] Concurrency-safe rejection of used-tag deletion
- [x] Shared schematic-item deletion confirmation, including failure feedback
- [x] Schematic-row visual identity, icon actions, fixed controls, and list-only scrolling

### Phase 2 — Library structure — Complete

- [x] Unified Asset Library
- [x] Collections-first navigation
- [x] Nested collections
- [x] Persistent folder sidebar
- [x] Breadcrumbs
- [x] Navigation history
- [x] Remember last opened collection

### Phase 3 — Browsing and everyday usability — Complete

- [x] Redesigned schematic cards — visual/copy redesign and capability-gated favorites access implemented locally
- [x] Card context menus — right-click, keyboard and touch-visible ⋯ beside 3D preview; rows retain direct buttons
- [x] One-click command copying improvements
- [x] Direct asset links and asset navigation history
- [x] Drag-and-drop collection organization — default move; Alt/Option or explicit Add preserves source
- [x] Favorites and frequently used assets

### Phase 4 — Organization conveniences — Pending

- [ ] Frequently used tag suggestions
- [ ] Default smart collections

### Phase 5 — Automated uploads — Partial (single-file automation implemented)

- [x] Simplified upload workflow
- [x] Global drag-and-drop uploads
- [x] Automatic thumbnail generation
- [x] Custom camera capture
- [x] Multi-angle AI captures
- [x] AI-generated names, descriptions, and tag suggestions in upload page/modal
- [x] AI suggestions restricted to existing studio tags
- [x] Optional custom thumbnail upload
- [x] Description editing for existing schematics
- [x] Manual overrides and fallback behavior
- [ ] Basic schematic metadata
- [x] Batch uploads

## Final direction

AI-assisted subcollection organization (6.2) is deferred until after its own plan. Description storage, upload entry and AI generation are implemented. Automatic grouping is not implemented.

Prioritize simplicity, convenience and practical usability over feature complexity.

The application should be comfortable to leave open throughout an entire Minecraft building session, allowing builders to quickly switch between collections, find reusable assets, copy schematic commands and contribute new builds.

Avoid unnecessary architectural complexity or speculative features. Review both repositories, preserve existing working functionality and make implementation decisions based on the actual codebase.

Local personal-feature activation (2026-12-08): configured DB storage/index readiness passed, backend `.env` now enables the feature, and the local API was restarted. Browser-origin CORS/header/preflight checks passed. Reload Library to discover capabilities; real authenticated use remains to be exercised. Historical gate-off notes above describe earlier implementation checkpoints.
