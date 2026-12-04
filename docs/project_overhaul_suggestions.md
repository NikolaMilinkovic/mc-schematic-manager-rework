# Minecraft Schematic Manager — Application Overhaul

## Objective

Improve the application's overall usability, organization and efficiency for everyday Minecraft building workflows.

The application should feel like a modern visual asset library and file explorer rather than an administration panel. Builders should be able to easily navigate collections, discover reusable assets, retrieve schematics and contribute new assets with minimal manual effort.

Build upon the existing frontend and backend functionality. Inspect the current implementation before making architectural decisions.

Implement the tag data model, management page, and existing data-entry integrations first. The reviewed [tag implementation plan](../../mc-schematic-manager-server/docs/plans/studio-tags.md) defines this first implementation phase; its [adversarial review](../../mc-schematic-manager-server/docs/plans/studio-tags-adversarial-review.md) records the required safeguards and verification.

## Implementation status and next session

Updated: 2026-12-03. **Phases 1 and 2 are complete in the local workspace.** The remaining sections retain the full overhaul requirements; they are not all implemented. Remote hosting has not been deployed.

Completed in both repositories:

- Studio-owned Tag model, stable ID references, scoped CRUD API, and owner-managed `/settings/tags` page. Members can view/select tags; only owners manage the vocabulary.
- Predefined ID-based selection in all existing schematic/collection upload and edit forms, plus current-name search, filters, and label resolution. New studios receive 28 starter tags.
- Configured database migrated: 70 tags linked to 31 schematics and 10 collections. The fresh backup, isolated rehearsal, and live verification preserved all 50 original records, including files, metadata, and memberships.
- Used-tag deletion blocked, including concurrent assignment/deletion. Tag deletion reuses the same `ActionConfirmModal` as schematic items, with inline failure feedback and a loading state.
- Tags page matches Browse Schematics row surfaces, shared button/input styles, and rename/delete icons. Only the tag list scrolls; heading, creation form, and search stay fixed, including on mobile.

Sections **5.1, 5.2, 5.3, and 5.6 are complete**. Frequently used tag suggestions (5.4), AI tag integration (5.5), smart collections, and Phases 3–5 remain pending.

Latest verification: frontend production build, scoped ESLint, and all 6 tag-store tests passed. Mocked browser checks passed for owner CRUD, member read-only access, draft retention, tag selection, and shared schematic/tag deletion confirmations, including cancellation, loading locks, and used-tag rejection. Earlier scrolling checks covered desktop, short windows, and mobile touch.

Phase 2 completed:

- Unified `/library` workspace and `/library/collections/:id` routes; old collection links redirect. Root retains access to every schematic; collection views show direct children and direct schematic assignments.
- Optional collection parents, versioned moves, complete scoped tree API, cycle/depth validation, and transactional create/move/delete serialization. Parent deletion is blocked while children exist; schematic membership remains many-to-many.
- Persistent collapsible folder sidebar with collection name/tag search, mobile folder drawer, breadcrumbs, parent navigation, native back/forward history, and validated last-location restoration scoped by actor/studio.
- Existing Browse Schematics colors, surfaces, rows/cards, buttons, filters, forms, preview/upload/edit flows, and shared confirmation reused. Controls remain fixed while content scrolls; phone row actions wrap within the row.
- Refresh failures preserve drafts/preferences; concurrent route/read/account transitions cannot replace a newer location or leak an older account's cached assets.

Phase 2 verification: 77 backend checks, 50 frontend tests, production build, mocked desktop/mobile browser suite, and scoped lint/baseline comparison passed with no new lint violations. Four pre-existing hook lint errors remain in reused pages. Read-only configured DB audit/transaction probe and authenticated GET smoke checks passed for all 3 studios and 10 existing root collections. Real local UI navigation also passed in a browser restricted to reads. No hierarchy migration or live asset/collection data writes were needed. Updated local frontend and API are running.

See the [Phase 2 plan](../../mc-schematic-manager-server/docs/plans/library-structure.md), [implementation review](../../mc-schematic-manager-server/docs/plans/library-structure-adversarial-review.md), and [runbook](../../mc-schematic-manager-server/docs/collection-hierarchy.md). Read [STYLE_REFERENCE.md](STYLE_REFERENCE.md) before further overhaul UI changes; keep the existing styling direction.

Post-Phase-2 follow-up completed:

- 2026-12-04: standardized built-in/custom modal and sidebar close controls through one borderless recipe and X icon; retained focus/disabled behavior. Removed Add Collection's drag/drop hint while keeping its handlers. Moved list-row 3D preview into the right-hand actions; card view retains its overlay. Keyboard activation is isolated from row-level Get, with a browser regression check.

- Corrected dark texture-atlas seams in both 3D preview paths with texel-center sampling; cached UV data and schematic files are preserved. Generated floor regression and read-only Sand Stone Palette comparison verified the fix. Removed the redundant collection editor/sidebar back arrow while retaining toolbar navigation; empty-collection surfaces now match the Library sidebar (surface at 65% opacity).

- Upload New Schematic modal field consistency pass: Name/File/Image share the same input surface and muted placeholders, labels match the upload page, Collections label simplified, instructional drag/drop text removed, and idle preview text muted. Drag/drop/paste and submission behavior remain. Desktop/mobile modal checks and preview/image upload regressions passed; existing inline-preview lint debt remains unchanged.

- Project typography unified using the existing configured families: locally hosted Inter Tight for body/controls and Sora for headings. Shared reset-safe native inheritance and a scoped Toastify override remove Times New Roman/mixed fallback rendering. Font assets, licenses, and preload links are included; the upload-only workaround was removed. The style reference records the shared roles and browser coverage. This is typography consistency work, not a new palette or unrelated UI redesign.

- Upload-page visual first pass implemented for consultation: file-first picker, consistent scoped typography/placeholders, quieter panel, compact empty preview, metadata/preview columns, and a fixed submission footer with a scrolling body. Mobile stacks the columns. Desktop/mobile layout and mocked preview/original-image upload checks passed; existing hook lint debt is unchanged. This visual pass does not complete the deferred Phase 5 upload automation work.

- Current accent candidate restores green content/outline while sharing the exact same neutral background as secondary actions: elevated surface at 55% opacity, 65% on hover. No separate darker/green-tinted fill. Active Filters shares the accent recipe; its X shares the secondary surface and stronger neutral hover border. Empty child-collection strips are omitted. This supersedes the earlier tint and neutral-only primary experiments; the user is still reviewing the accent direction.

- Latest revision: primary save/upload actions now share the liked neutral Details/Upload/Manage surface, including modal/sidebar actions. Removed green hover fills from secondary/card action recipes. Breadcrumb/collection back arrows use the same light icon and neutral surface/border. Active Filters/pagination keep selection outlines. This supersedes the outlined green primary-action experiment below; see the style reference.

- Latest button identity supersedes earlier green-fill treatments: primary accents use white content, green borders, and transparent backgrounds, matching the active Browse view toggle. Shared Mantine Button defaults apply the schematic-card treatment to secondary actions; existing sidebar/item controls and destructive styles are preserved. Pagination numbers remain white. Manage's header matches Upload. Studio Tags search shares the creation panel underneath the form, and delete hover no longer highlights the row. See the current style reference.

- Filters now has an adjacent clear X only when active, including immediate clearing of search drafts before debounce. Child-collection tiles omit the section title/chevrons and use compact vertical spacing.
- Save/upload actions, selected pagination numbers, and back-to-top use green borders/text with translucent accent backgrounds. The shared primary-action class covers collection details, collection schematic upload/manage, standalone upload, and schematic edit; see the updated style reference.

- Removed the embedded Library's redundant Browse Schematics heading and Refresh collections button; automatic refresh and failure retry remain.
- Active schematic filters use the existing green accent for border/text and a translucent background with the shared button transition. No extra status text or looping animation.
- Added the optional schematic `description` field, validated upload/edit support, frontend types, and an explicit additive backfill. Initial configured DB backfill: 31 records, verified files/other fields and collections unchanged. See the [description runbook](../../mc-schematic-manager-server/docs/schematic-descriptions.md). AI generation and organization into subcollections remain deferred (4.5 and 6.2).
- Repaired preview handling of blank/altered canvas texture data in saved and upload previews. Invalid derived atlas caches rebuild from retained packs; unreliable canvas extraction disables derived-pixel caching instead of producing an empty scene or false texture error. Healthy caches are reused. The exact user browser trigger remains unconfirmed; the user confirmed solid blocks now appear.
- Schematic image upload/edit preserves original file bytes, avoiding corrupted canvas exports. BlurHash has a neutral fallback when pixel extraction is unreliable. The user confirmed image upload works; already-stored corrupt images need the original reselected.

Follow-up verification includes 83 backend checks, 57 frontend tests, production build, the existing desktop/mobile Library browser suite (including active-filter colors), and a new mocked preview/image browser regression suite. Real Hollow Village Hall rendered in both preview paths after intentionally corrupting cached pixels and after simulating blocked reads. The configured DB's final description audit reports 31 total, zero missing, zero invalid. Existing lint debt remains separate; no dependency upgrade or renderer patch change was needed for this repair.

**Next session: Phase 3 — Browsing and everyday usability.** Plan/review the remaining checklist before implementation. Do not rerun the tag migration or reopen completed foundations without a concrete issue. Future remote deployments must update all API writers before enabling nesting; old writers do not protect child collections.

The configured DB is already finalized for tags. Other deployment databases need their own audited cutover; use the [tag runbook](../../mc-schematic-manager-server/docs/studio-tags.md). Both repositories contain uncommitted work, including changes from before this overhaul; preserve it. Existing global lint debt remains separate from this work.

## 1. Application structure and navigation

### 1.1 Unified Asset Library

Combine the existing Schematics and Collections pages into a unified library workspace. Users should be able to browse schematics and navigate collections without switching between separate application sections.

### 1.2 Collections-first navigation

Make collections the primary method of organizing and exploring assets. The interface should prioritize browsing collections and their contents while preserving access to the general schematic library.

### 1.3 Persistent folder sidebar

Introduce a persistent sidebar displaying collections in a folder-like structure. Users should be able to switch between collections directly from the library workspace.

### 1.4 Nested collections

Allow collections to contain subcollections, creating a folder hierarchy similar to a traditional file explorer. Preserve the ability for a single schematic to belong to multiple collections without duplicating its file.

### 1.5 Breadcrumb navigation

Display the current collection hierarchy above the asset browser. Allow users to navigate directly to parent collections through the breadcrumbs.

### 1.6 Remember last opened collection

Remember the collection the user last visited and restore it when they return to the application. Handle deleted or inaccessible collections gracefully.

## 2. Asset browsing and interface

### 2.1 Redesign schematic cards

Redesign schematic cards to prioritize thumbnails, asset names and essential actions. Reduce unnecessary buttons and visual clutter, allowing users to browse assets more comfortably.

Keep schematic retrieval and favoriting easily accessible.

### 2.2 Right-click context menus

Introduce context menus for schematic actions such as editing, downloading, deleting and managing collection membership.

Provide a visible menu button as an alternative to right-clicking. Preserve existing functionality and deletion confirmations.

## 3. Everyday interactions and efficiency

### 3.1 One-click FAWE command copying

Keep copying the schematic's FAWE load command as an immediately accessible primary action. Provide clear confirmation when the command has been successfully copied.

Retrieving a schematic should require as little interaction as possible.

### 3.2 Global drag-and-drop upload

Allow users to drop schematic files directly into the library workspace to initiate uploading, without first navigating to the upload page or opening the upload modal.

### 3.3 Drag assets into collections

Allow users to drag existing schematic cards onto collections in the folder sidebar to add them to those collections.

Adding an asset to another collection should not remove its existing memberships or duplicate the underlying file.

### 3.4 Direct asset links

Give individual schematics shareable URLs. Coworkers should be able to open a shared link and directly access the corresponding schematic, subject to existing studio access restrictions.

### 3.5 Back and forward navigation

Support browser back and forward navigation when moving between collections and opening assets. Navigation should behave naturally, similarly to a file explorer.

## 4. Upload workflow and automation

### 4.1 Redesigned upload workflow

Simplify the upload process around the following workflow:

**Drop or select schematic → Automatically generate information → Review → Save.**

Minimize required manual interaction while keeping generated information editable.

### 4.2 Automatic thumbnail generation

Use the existing 3D schematic renderer to automatically generate a thumbnail when a schematic is selected for upload.

Automatically position and frame the camera so that the schematic is clearly visible. A separate manually provided image should no longer be necessary when automatic rendering succeeds.

### 4.3 Custom camera thumbnail capture

Allow users to rotate, reposition and zoom the existing 3D preview and capture the current camera view as the schematic's thumbnail.

### 4.4 Optional custom thumbnail upload

Preserve the ability to upload a custom screenshot or image instead of using the automatically generated thumbnail.

### 4.5 AI name and description generation

Use AI to analyze the schematic's rendered appearance and suggest an appropriate, descriptive name.

Automatically populate the name field while allowing the user to modify it before saving.

Also generate a concise plain-text description of the schematic's visible contents and purpose. Persist it as `Schematic.description`, alongside the name and managed tags, and allow manual correction. The description is optional; AI availability must not be required to save or use a schematic.

**Current metadata foundation:** optional plain-text `description` with an empty-string default and a 5,000-character limit. Upload/edit APIs accept it; older clients that omit it preserve saved text. Existing schematics receive only an empty field where it is missing, without changing files, IDs, tags, memberships, timestamps, or edit versions. AI generation and new description-entry UI remain part of the later upload workflow; no automatic organization is implemented now.

### 4.6 AI tag suggestions

Use AI to identify appropriate tags based on the schematic's appearance.

Provide the AI with the studio's predefined tags and allow it to select relevant tags from that vocabulary.

### 4.7 Automatic multi-angle AI captures

Automatically capture several different camera angles of the schematic and provide them to the AI for analysis.

These captures should happen without requiring the user to manually rotate the schematic or take screenshots. They should not overwrite the user's selected thumbnail.

Reuse the existing OpenAI backend integration where appropriate.

### 4.8 Manual overrides and AI fallback

All automatically populated fields must remain editable.

If AI analysis fails, users must still be able to manually enter a name and optional description, select tags and upload the schematic. If thumbnail generation fails, users should be able to provide a custom image.

AI availability must not become a requirement for uploading.

### 4.9 Batch uploads

Allow users to select or drop multiple schematic files in a single upload operation.

Apply the automatic thumbnail and AI metadata functionality to each schematic individually, allowing users to review and adjust the generated information before saving.

Respect the existing backend upload concurrency restrictions. Preserve successfully uploaded assets if another file fails.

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

### 5.5 Restrict AI to existing tags — Pending AI integration

AI-generated tag suggestions must only reference valid tags from the studio's predefined vocabulary.

Validate suggestions against the available tags. AI must not automatically create new tags or introduce inconsistent variations.

### 5.6 Existing tag migration and integration — Complete

Create Tag records for existing schematic tags, collection tags, and the legacy owner tag vocabulary, then link existing assets through tag IDs. Preserve original string fields during cutover. Case/whitespace equivalents may share an ID under the existing case-insensitive identity rule; do not merge synonyms or distinct words.

Use an audited, resumable one-time migration with verification and a documented cutover/rollback procedure. Do not run migration automatically on application startup. Preserve asset IDs, files, images, collection memberships, and timestamps.

Update every active upload/edit path, tag filter, search query, and label response to use the managed vocabulary. Allow collections to have no tags; keep the current requirement of at least one tag for schematic uploads and edits. Keep forms and drafts intact when vocabulary loading or a save fails.

## 6. Smart collections

### 6.1 Default smart collections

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

Automatic child-collection creation and assignment are future work. This update only establishes the description field; do not implement the organizer now. Reuse existing schematic IDs/files and preserve memberships outside the selected collection. Decide the detailed grouping and assignment workflow when that feature is planned.

## 7. Personal productivity

### 7.1 Favorites

Allow individual users to mark and unmark schematics as favorites.

Favorites should be personal to each account and should not modify the schematic's shared collection memberships.

### 7.2 Favorites system folder

Provide a dedicated Favorites entry in the library sidebar, displaying all schematics favorited by the current user.

### 7.3 Frequently used schematics

Track how frequently each user successfully retrieves a schematic through the FAWE command-copying action.

Provide a convenient Frequently Used entry in the library, displaying the user's most frequently retrieved assets.

This represents retrieval frequency, not confirmed placement inside Minecraft. Do not introduce a separate usage history or studio analytics dashboard.

## 8. Automatic schematic metadata

### 8.1 Basic schematic dimensions

Automatically extract and store the schematic's width, height and depth in blocks.

Display this information where appropriate when inspecting or editing an asset. Update it whenever the underlying schematic file is replaced.

### 8.2 File information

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

- **Batch uploads:** Implement batch processing using the existing upload infrastructure, processing files sequentially where necessary. Basic upload feedback is expected, but a dedicated background queue, retry system or folder importer is not required.
- **Existing tags:** Perform the one-time additive migration in section 5.6, preserving existing assignments and original string fields. A user-facing migration feature, destructive cleanup, semantic merging, and forced manual retagging remain outside scope.
- **Smart collections:** Because tags are flat rather than hierarchical, define each default smart collection using appropriate explicit tag-matching rules.
- **Drag-and-drop uploads:** Do not automatically assign the current collection during uploads. Collection assignment should remain a deliberate user choice.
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
- Folder imports and dedicated background upload queues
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

### Phase 3 — Browsing and everyday usability — Next

- [ ] Redesigned schematic cards
- [ ] Context menus
- [ ] One-click command copying improvements
- [ ] Direct asset links
- [ ] Drag-and-drop collection organization
- [ ] Favorites and frequently used assets

### Phase 4 — Organization conveniences

- [ ] Frequently used tag suggestions
- [ ] Default smart collections

### Phase 5 — Automated uploads

- [ ] Simplified upload workflow
- [ ] Global drag-and-drop uploads
- [ ] Automatic thumbnail generation
- [ ] Custom camera capture
- [ ] Multi-angle AI captures
- [ ] AI-generated names, descriptions, and tag suggestions
- [ ] Manual overrides and fallback behavior
- [ ] Basic schematic metadata
- [ ] Batch uploads

## Final direction

AI-assisted subcollection organization (6.2) is deferred until after its own plan. Description storage is available as a data foundation; adding it does not enable automatic generation or grouping.

Prioritize simplicity, convenience and practical usability over feature complexity.

The application should be comfortable to leave open throughout an entire Minecraft building session, allowing builders to quickly switch between collections, find reusable assets, copy schematic commands and contribute new builds.

Avoid unnecessary architectural complexity or speculative features. Review both repositories, preserve existing working functionality and make implementation decisions based on the actual codebase.
