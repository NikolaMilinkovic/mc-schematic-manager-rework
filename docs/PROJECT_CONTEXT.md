# Minecraft Schematic Manager Context

Updated: 2026-12-04. Based on current source in both repositories, including uncommitted work. The tag phase is implemented, migrated on the configured database, and verified through authenticated read API smoke checks. Other hosting environments were not deployed.

Card context menus and bulk selection are implemented locally in both repositories. Selected cards retain the copy-success overlay/checkmark with a green border; whole-card clicks toggle selection except 3D preview. Bulk delete, collection add/remove/move, and bounded ZIP download are covered by isolated DB and mock-backed browser tests. See [usage, verification, and rollout](schematic-card-selection.md). These changes are not deployed; all API processes must use the coordinated backend before bulk writes are enabled. Rows also have a far-right checkbox and a subtle green selected highlight. A 0.4-second mouse/touch hold selects cards or rows. Selection controls disappear when selection is empty; pending single-item actions and uncertain-result recovery remain visible.

The sidebar now supports context menus, direct single/batch schematic drag, Alt/Option-add, Expand all / Collapse all, and Reveal current collection. Alphabetical ordering is the default at every level; explicit folder reorder saves a manual sibling order, and Sort alphabetically resets it. Folder drag supports before/after, nesting, and root placement. Saved order/modes are shared; expansion stays local. Ordering controls require the updated API capability, with atomic layout revisions across structural writes and metadata renames. See the [sidebar implementation plan](plans/library-sidebar-actions-and-ordering.md). No application data migration or deployment was performed.

Phase 2 is complete: unified library, nested collections, folder sidebar, breadcrumbs/history, and scoped last-location restoration. Local frontend/API are updated and passed read-only UI/API smoke checks; no hierarchy migration or live asset/collection data writes were needed. See the [plan](../../mc-schematic-manager-server/docs/plans/library-structure.md), [review](../../mc-schematic-manager-server/docs/plans/library-structure-adversarial-review.md), and [runbook](../../mc-schematic-manager-server/docs/collection-hierarchy.md). Read [STYLE_REFERENCE.md](STYLE_REFERENCE.md) before further UI work. Browse Schematics remains the accepted visual reference. Remote hosting was not deployed.

## Purpose and user context

We are opening a Minecraft Bedrock studio. This app stores and organizes simple, reusable map-building assets/schematics so builders can find a piece, see it, and get it into their building workflow.

Typical use: upload a building, tree, decoration, or other map piece with an image and tags; group related pieces into collections; find them later and download the file or copy a FAWE load command.

The expanded direction is a central visual asset platform for the whole Minecraft studio: preserve schematics, introduce projects and Models & Entities, and add other asset types as needed. See the [platform scope](plans/studio-asset-platform.md), [implementation checklist](plans/studio-asset-platform-implementation.md) and [adversarial review](plans/studio-asset-platform-adversarial-review.md). New files/previews will use the existing configured S3 bucket; MongoDB retains metadata and relationships, and existing schematic binaries stay in MongoDB. P0 backend contracts, disabled authenticated capabilities, limits and a read-only storage audit are implemented locally; 9 foundation tests passed. P1 Project catalog CRUD, studio-scoped pagination, idempotent creation, revision-guarded edits/deletion, owner-managed member grants and readiness tooling are implemented. Direct single/batch schematic assignment, project-scoped Library/personal queries, captured project uploads and separate index readiness are also implemented. P2 frontend adds flat schematic navigation, version-guarded assignment, captured upload destinations and owner-managed project grants. UI follow-up removes project overview/list pages and global project filters: sidebar parents only toggle with animated children/chevrons, leaves navigate, context menus create/edit/delete projects, and collapsed icons expose nested flyouts. Project modals/fields reuse existing styling and deletion confirmation. Upload project fields sit below previews; row favorites match outlined buttons with filled yellow stars. A temporary header toggle switches between original and experimental workspaces. New type links remain hidden. PROJECT_CATALOG_ENABLED and PROJECT_SCHEMATICS_ENABLED default off in code; both are now true in the local backend .env after user-authorized index preparation and restart. Build and 32 mock-backed Project browser checks pass; existing personal/drop/preview/selection/metadata browser regressions pass. New modules pass lint; five existing touched-file hook errors were reproduced from HEAD. P3 logical model records/S3 file services and coordinated activation remain open. Legacy collection data and binary storage are unchanged. All 22 project checks passed, including 13 real HTTP/auth/transaction tests on an isolated local replica set; 9 platform checks passed. After the user updated AWS permissions/CORS, all eight metadata checks resolve and all four app origins match GET/HEAD and Content-Disposition exposure. Actual private/signed transfers, upload checksums/conditional writes and cleanup still gate file activation. Configured DB project storage/indexes were subsequently prepared for local activation; no assets were converted and no bucket changes were performed. Existing feature and verification notes below are historical snapshots and may predate later work.

Keep the focus on storage, organization, discovery, previews and fast reuse. Explicit related-asset links are now part of the expanded scope; production approvals, shipped revisions, automated dependency tracking and change notifications are not assumed requirements.

Navigation scope amendment: Schematics is a flat list under Library, Favorites, Frequently Used and each project. Clicking it shows all matching assets directly; no schematic subcollections, collection pickers or collection upload destinations in the new shell. Existing collection data/legacy links remain compatible, and project ownership is assigned directly to assets. This is a plan update; the current UI has not been changed.

## Repositories and stack

| Part              | Location                                            | Main technologies                                                                                                                                       |
| ----------------- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Frontend          | `/ddisk/personal-repos/mc-schematic-manager-rework` | React 19, TypeScript, Vite 8, Mantine 9, Sass, Zustand, React Router 7.                                                                                 |
| Backend           | `/ddisk/personal-repos/mc-schematic-manager-server` | Node.js, Express 4, Mongoose 8, MongoDB. CommonJS modules.                                                                                              |
| Browser preview   | Frontend                                            | `schematic-renderer` pinned to `1.1.25`, Three.js, `nbtify`.                                                                                            |
| External services | Backend                                             | S3 for schematic images; Cloudinary for collection/profile images; external FAWE upload service; email for password reset. OpenAI endpoint also exists. |

Frontend calls the API through `src/lib/custom_fetch.ts`, using `VITE_BACKEND_URL`. Zustand stores hold schematic, collection, and user state. User state and selected UI preferences persist in localStorage.

Login uses Passport Local and bcrypt. Owners log in with email; managed studio users with username. Backend issues a JWT, also saves it as `session_id`; most app routes authenticate by matching the raw `authorization` header to that stored value. Frontend reads its `token` cookie to set that header. A 401 clears persisted auth and redirects to login.

## Existing features

### Schematics

- Upload one schematic with a name, at least one predefined studio tag, and a separate preview image. Optionally assign multiple collections.
- Upload available through a dedicated page and modals from browsing/collection screens.
- File picker advertises `.schematic`, `.schem`, `.zip`. Drop/paste handlers recognize `.schematic` and `.schem`, plus image files; they process only the first dropped/pasted file. ZIP acceptance is not a batch-import feature.
- Images are compressed in the browser; BlurHash data supplies loading placeholders.
- Browse as cards or rows, with pagination. Main schematic list defaults to 100 items per page, newest first.
- Search names/tags; filter by tags and collections. Tags match any selected tag; selected collections match assets belonging to any selected collection. Different filter categories combine.
- Open a stored asset in an interactive 3D preview; upload forms also offer inline preview of the chosen local file.
- Download the original file, preserving its original filename when available.
- Clicking an eligible schematic card outside selection mode copies a generated FAWE command; the context menu starts with Select and contains no Copy action or title. Row view retains its existing Get schematic control.
- Edit name, tags, collection memberships, image, and optionally replace the file through a drawer.
- Delete a schematic, with confirmation. Removing it from a collection is a separate action and preserves the asset.

### Collections

- Flat, named groups with tags and a cover image. One schematic can belong to multiple collections.
- Create, search by name/tags, browse cards/rows, edit, and delete collections.
- Collection details show a searchable, paginated list of member schematics.
- Add existing schematics through a searchable membership picker; selections survive paging/search changes until saved.
- Membership saves send explicit additions/removals, capped at 500 changes per save.
- Collection lists use lightweight summaries with `schematicCount`; full membership arrays are not sent in list summaries. Collection details fetch the current schematic page separately.

### Accounts and interface

- Studio-owner registration, login/logout, password reset.
- Managed studio-user accounts with editable credentials and permission checkboxes for schematic, collection, and profile actions.
- Profile editing: username, avatar, password; owner email/studio name; basic counts and account statistics.
- Responsive navigation, light/dark theme, toast feedback, remembered card/row layout, collapsible panels.

### Library structure

- `/library` combines root collections with the existing full schematic browser. `/library/collections/:id` shows direct child collections and directly assigned schematics. `/` restores last location; legacy collection URLs redirect with replacement.
- Persistent collapsible folder rail (280px/64px) with collection name/tag search, mobile folder drawer, breadcrumbs, parent links, and browser back/forward. Existing collection metadata editing is available in its drawer; creation supports nesting and explicit parent/root moves.
- Flat legacy collections remain at root without a backfill. Collections have one optional parent; schematics still belong to multiple collections. Owner references remain the source of collection ownership.
- Structural create/move/delete operations use a shared per-owner transaction write. Versioned moves reject stale edits; cycles, foreign parents, and more than 64 levels are rejected. Parent deletion requires moving/removing its children first and preserves schematic records.
- Last location is validated and stored per actor/studio. Failed reads retain known data, preferences, and drafts; stale/account-switched reads and old route cleanup cannot replace current data/navigation.
- Shared dark surfaces, controls, rows/cards, previews, forms, and confirmation modal are retained. Phone row actions wrap without clipping. The original Phase 2 pass retained existing fonts. The later typography follow-up loads the configured Inter Tight/Sora faces locally and fixes native/reset and Toastify inheritance; the light/dark color-theme mismatch remains separate.

### Studio tags

- Dedicated `/settings/tags` page, reachable from desktop/mobile user menus. Owners create, rename, and delete vocabulary entries; studio members can view/select them through permitted workflows.
- Studio-owned `Tag` records have stable IDs and case-insensitive normalized-name uniqueness. Schematics and collections store authoritative `tag_ids`; responses also resolve current names as `tags` for visible labels.
- Upload/edit and collection create/edit use controlled ID-based selectors. Collection tags may be empty; schematics still require at least one. Unavailable selections and vocabulary failures preserve drafts.
- Renaming preserves assignments. In-use deletion is blocked for both schematics and collections, including concurrent assignment/deletion through a shared Tag write within a transaction.
- New studios receive 28 starter tags atomically with account/studio creation. Existing studios retain their migrated vocabulary. Legacy stored strings and owner `collection_tags` are frozen migration snapshots.
- The configured DB tag cutover created 70 tags and linked 31 schematics plus 10 collections. All 50 original records were verified unchanged against a private BSON backup. The tag phase itself added no general library UX, AI integration, smart collections, or tag-frequency feature; library structure was delivered separately in Phase 2.

## File handling and storage

Upload flow:

1. Browser sends multipart form data: schematic binary, metadata, image data, BlurHash, collection choices.
2. Backend resolves the acting user's studio and hashes the file bytes with SHA-256.
3. Identical bytes already stored in that studio are rejected, even if renamed.
4. Puppeteer uploads the file to `https://schem.intellectualsites.com/fawe/index.php` and extracts its returned upload identifier/type.
5. Backend uploads the preview image to S3 and saves the schematic record, including the original binary and generated command.
6. Backend links the record to the owner's library and selected collections. Link failures can return warnings even when the asset itself was saved.

Generated command format: `//schematic load <type> url:<upload>`.

Downloading serves the original binary from MongoDB. Requesting the FAWE command can refresh the external upload when `last_updated` is more than 30 days old. This also changes that timestamp.

Default upload/replacement limit: **10 MiB**, configurable with `SCHEMATIC_MAX_FILE_BYTES`. One multipart schematic upload/edit runs at a time per API process; other requests receive 503 with retry guidance. No processing queue exists.

File replacements overwrite the current file. Record-version checks reject conflicting concurrent schematic writes; they do not retain previous file versions. Duplicate rejection uses exact bytes, not visual similarity.

Backend startup requires the schematic content-hash migration marker and unique index. Procedure: backend `docs/schematic-hash-migration.md`.

Startup also requires the finalized tag migration, exact tag/reference indexes, and transaction-capable MongoDB. Tag migration is an explicit offline operation, never automatic startup work. The configured DB is ready; follow backend `docs/studio-tags.md` when deploying against another database. Old name-based write payloads receive a reload conflict.

## Main data records

| Record       | Relevant fields and relationships                                                                                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Schematic`  | `name`, optional plain-text `description` (default `''`, max 5,000 characters), `studio_id`, authoritative `tag_ids`, legacy `tags` snapshot, `original_file_name`, binary `file`, `content_hash`, `fawe_string`, timestamps, image key/URL, BlurHash.     |
| `Collection` | Name, optional `parent_id`, `hierarchy_version`, authoritative `tag_ids`, legacy tag snapshot, timestamps, schematic ID array, image, BlurHash. Ownership is associated through the owner's collection references. Missing parent/version means root/zero. |
| `Tag`        | Studio ID, display/normalized names, timestamps, edit version, internal reference revision. Stable references support renaming without rewriting assignments.                                                                                              |
| `User`       | Owner account, schematic/collection references, legacy embedded studio name/member references, permissions.                                                                                                                                                |
| `StudioUser` | Managed account, `parent_user_id` pointing to owner, permissions, avatar.                                                                                                                                                                                  |
| `Studio`     | Separate studio record with owner reference and membership/settings fields. Modern schematic handlers resolve this context; some account/collection code still uses the older owner-linked structure.                                                      |

## Preview implementation

Stored-asset preview loads the schematic binary and renders in a canvas. Its modal supports reset view, retry, loading/error/empty states, Escape close, focus handling, and cancellation on close.

Fallback textures come from `public/vendor/vanilla-resource-pack.zip`, a Java-style resource pack. The preview library is patched locally through `patch-package` for cleanup, cancellation, initialization, and rendering behavior. Preserve the pinned renderer version and inspect `patches/README.md` before changing it. Inline upload preview is a separate component.

Dark atlas-edge seams are corrected in both preview paths by half-texel inset sampling through the asset-loader public UV lookup. Cached rectangles are preserved and the wrapper is installed once per loader. Generated white-concrete floor/browser regressions verify sampling; Sand Stone Palette was compared read-only. See `patches/README.md` before upgrading the renderer.

Both preview paths now await renderer initialization and share pack loading/texture validation. A fully transparent cached atlas reproduces the missing-solid-block symptom while separate entity/liquid textures still appear. Invalid derived atlases rebuild from retained pack ZIPs. Before trusting pixel reads, `src/lib/canvasReadback.ts` checks a fixed color pattern. If extraction is blocked/altered, disable pixel-atlas caching and rebuild without extraction; do not reject a valid live canvas based on blocked reads. Healthy caches stay reusable. The precise browser/GPU/privacy trigger on the user's machine was not established; the user confirmed solid blocks and image uploads work after this repair.

Schematic upload, collection upload, and schematic edit preserve original image bytes instead of canvas re-encoding. BlurHash uses a neutral placeholder if extraction is unreliable; other shared image compression callers retain original files on failed readback checks. Already-saved striped images require selecting the original again. `npm run test:preview:browser` mocks all APIs and covers fresh/corrupt/protected saved previews, protected inline upload, and byte-exact image upload. Its fixture contains ten spaced common blocks, generated locally, with no user schematic data.

Bedrock studio context does not mean Bedrock conversion is implemented: no native `.mcstructure` upload workflow, Java-to-Bedrock conversion, or direct Bedrock placement integration exists in current app code.

## Partial features and known limits

- Notifications are hardcoded sample data with local read/unread state. No real notification or backup/export service is behind them.
- `POST /openai/image-to-json` analyzes an image and returns suggested name, description, and tags. It has no frontend integration. The schematic description field now exists; automatic generation and automatic subcollection creation/assignment remain deferred.
- `/edit-schematic/:id` is a placeholder route. Actual editing works through drawers.
- No batch/folder import, automatic thumbnail capture, saved searches, favorites, or general bulk metadata editing.
- Permission UI exists, but backend permission enforcement is inconsistent. Do not assume all permission checkboxes are enforced by every route.

## Code entry points

Paths below are relative to the corresponding repository.

| Area                       | Frontend                                                                                        | Backend                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Routing/API setup          | `src/App.tsx`, `src/lib/custom_fetch.ts`                                                        | `app.js`, `routers/`                                                                              |
| Schematic browsing/actions | `src/pages/browse_schematics/`, `src/store/schematic_store.ts`                                  | `controllers/schematics/methods/`, `routers/schematics_router.js`                                 |
| Upload                     | `src/pages/upload_schematics/`, `CreateSchematicModal.tsx` under collection details             | `middleware/schematicUpload.js`, `uploadSchematic.js` under schematic methods, `FAWE_string.js`   |
| Collections                | `src/pages/collections/`, `src/store/collections_store.ts`                                      | `routes/api/collection/`, `utils/collectionMembership.js`, `utils/collectionSummary.js`           |
| Preview                    | `src/components/schematicRendererModal/`, `src/components/schematicRendererInline/`, `patches/` | Binary file endpoint under schematic methods.                                                     |
| Accounts                   | `src/pages/profile/`, login/register/reset pages, `src/store/user_store.ts`                     | `controllers/auth/`, `authModule.js`, account routes under `routes/api/`                          |
| Data/storage               | Store types under `src/store/`                                                                  | `models/`, `utils/S3/`, `services/cloudinary.js`                                                  |
| AI groundwork              | No current UI integration.                                                                      | `controllers/openai/openAI_Controller.js`                                                         |
| Studio tags                | `src/pages/tags/`, `src/store/tags_store.ts`, shared tag selector under upload components.      | `models/tag.js`, `routers/tags_router.js`, `utils/studioTags.js`, `scripts/studio-tags.js`.       |
| Library structure          | `src/pages/library/`, `src/store/library_store.ts`; embedded browse/detail pages.               | `routers/collections_router.js`, `utils/collectionHierarchy.js`, existing create/delete handlers. |
| Projects/platform          | `src/pages/projects/`, `src/store/platform_store.ts`, `src/lib/assetTypes.ts`. | `models/project.js`, `routers/projects_router.js`, `utils/projectService.js`, `routers/schematic_project_router.js`. |

## Development and verification

Frontend commands: `npm run dev`, `npm run build`, `npm run lint`, `npm run test:preview`, `npm run test:preview:browser`, `npm run test:membership`, `npm run test:summaries`, `npm run test:tags`, `npm run test:library`, `npm run test:library:browser`. Browser tests need a local frontend preview and existing backend Puppeteer installation; API traffic is mocked.

Backend commands: `npm start` (default port 3000), `npm run test:hash`, `npm run test:membership`, `npm run test:summaries`, `npm run test:tags`, `npm run test:hierarchy`, `npm run test:descriptions`, `npm run migrate:descriptions`, `npm run migrate:tags`. Backend also has Docker deployment files. Service configuration is environment-based; use `.env.example` and backend docs without copying credentials into context files.

Focused tests cover preview helpers, membership changes, content-hash handling, collection summaries, and studio tags. Backend DB tests require guarded, isolated local databases; transaction-dependent suites use a replica set. Tag cutover verification passed 67 backend checks, 40 frontend tests, frontend build, and browser flows. Scoped lint passes; global lint retains 27 existing errors and 2 warnings with no added violations.

Phase 2 verification passed 77 backend checks and 50 frontend tests, production build, mocked desktop/mobile browser flows, scoped lint/baseline comparison, a read-only configured DB graph/transaction audit, and authenticated GET checks for all 3 studios/10 root collections. Four existing hook lint errors in reused pages are unchanged; no new violations. Other deployment environments still need all API writers updated before frontend nesting is enabled; no hierarchy data migration is required.

Preserve unrelated uncommitted changes in both working trees. The previous overhaul roadmap is retired; expanded platform scope and execution checklist are linked under Purpose and user context.

Post-Phase-2 follow-up: removed the redundant Library heading/manual refresh button; active filters use a steady green border/text/translucent fill. Description storage/API/backfill is complete: 31 configured DB records populated without changing other fields or collections, final audit pending/invalid counts zero. See the backend [description runbook](../../mc-schematic-manager-server/docs/schematic-descriptions.md). AI description generation and name/tag/description-based subcollection organization are deferred. Follow-up verification passed 83 backend checks and 57 frontend tests, build, and mocked Library plus preview/image browser suites. The user confirmed solid-block previews and image uploads now work. New modules pass scoped lint; reused components retain their existing lint debt.

Typography follow-up: Inter Tight is the shared body/control face, Sora the heading face. Both variable WOFF2 assets and licenses are hosted in `public/fonts/`; the theme owns stacks and `src/global/typography.scss` supplies native/reset-safe inheritance plus notification typography. Upload-only font workarounds were removed. Authenticated and auth/reset/error-page browser audits confirm local font loading and no serif fallback; Library browser regressions also check portal/native text.

Project navigation follow-up: Library active state includes /projects routes.
Project pins are persistent studio metadata with optimistic UI, revision guards,
unknown-result reconciliation and the existing pin icon. Separate server-backed
project search supports unloaded pages without filtering upload destinations.
The collapsed menu puts New Project first. Backend/UI tests cover these behaviors;
the local API was restarted with no additional live DB preparation or asset conversion.
