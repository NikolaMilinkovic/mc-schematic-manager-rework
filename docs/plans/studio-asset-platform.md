# Minecraft studio asset platform — scope

Updated: 2026-12-11.
Status: P0 backend foundation and P1 Project catalog/direct schematic assignment,
scoped queries and readiness tooling implemented locally. P2 flat navigation,
Project screens, assignment and permission editor are implemented and mock-tested.
Activation defaults off in code; local project flags are now enabled after user-requested
index preparation. Model/file features remain pending. S3 metadata/CORS
inspection passes; real file-transfer acceptance remains an activation gate.

Execution checklist: [implementation plan](studio-asset-platform-implementation.md).
Use that file to track work packages, acceptance and rollout. This document
defines product scope and the constraints those packages must preserve.
Read the [adversarial review](studio-asset-platform-adversarial-review.md) for
resolved planning gaps, storage inspection progress and remaining activation gates.

This is the roadmap for expanding Schematic Manager into a central visual asset
library for the Minecraft studio. Implement it incrementally as the studio's
work grows. Keep the existing schematic workflows and visual design.

The user-provided navigation references define the intended hierarchy, not a
request to replace the current theme with the references' appearance. Follow
[STYLE_REFERENCE.md](../STYLE_REFERENCE.md) and the [modal guide](../styles/MODALS.md).

## 1. Direction and scope

The platform should answer: what assets do we have, which project owns them,
what belongs together, and how do we preview and retrieve them?

Start with two asset types:

- **Schematics:** preserve the existing implementation, including upload/review,
  previews, FAWE copy, download, tags and personal views. The expanded navigation
  shows schematics directly, without collections beneath Schematics.
- **Models & Entities:** add logical assets for Blockbench work and associated
  Minecraft files. One asset can begin as a plan and acquire files over time.

Future types: Textures, Audio, Particles & VFX, Concept Art & References, and
Marketing Assets. Reserve stable type keys; implement each type only when needed.
Do not build empty modules or expose nonfunctional navigation entries.

Projects group the different types used to build an individual Minecraft project.
They are a new parent concept, not another name for a schematic collection.

### Required rules

1. Library includes every accessible studio asset, including assets with no project.
2. Favorites and Frequently Used are personal views of those same assets.
3. Project pages show assets owned by that project.
4. Navigation, collection membership and personal views never create asset copies.
5. Reuse from another project creates independent assets and file associations.
   Later source edits or deletion must not affect the destination.
6. Asset identity survives renaming, file replacement and changes in organization.
7. An asset may contain zero, one or many files and link to related assets.
8. Related assets can be opened directly from its detail page.
9. Schematics is a flat asset list in Library, Favorites, Frequently Used and
   each project. No schematic subcollections or folder hierarchy in these views.
10. Existing schematics stay usable throughout the rollout.

### Implementation defaults

Use these defaults for the first implementation; keep them explicit when
extending the platform:

- An asset has **one owning project or no project**, rather than multiple project
  memberships. Library is a global view, not a second owner.
- Importing a project-independent asset into a project also makes an independent
  copy. Moving an asset into a project is a separate explicit action.
- Schematic project membership is stored directly on the asset; it does not
  depend on collection membership. Existing schematic collections remain legacy
  data, outside the new navigation. Collection hierarchies for Models & Entities
  belong to that type and one project scope, or the project-independent scope.
- First Models & Entities release uses an uploaded thumbnail, file list and
  image preview. Interactive model rendering and animation playback follow only
  after a focused format-support investigation.

Storage decision: reuse the existing configured S3 bucket for new files and
previews, with MongoDB for records and relationships. Existing schematic binary
storage, S3 thumbnail keys and Cloudinary integrations remain in place.

## 2. Navigation and organization

Target hierarchy; future entries appear only after their modules are available:

```text
Library
  Schematics
  Models & Entities
    Nested collections
  [Future asset types]

Favorites
  Schematics
  Models & Entities
  [Future asset types]

Frequently Used
  Schematics
  Models & Entities
  [Future asset types]

Projects
  GOE - Bone Kingdom
    Schematics
    Models & Entities
      Nested collections
    [Future asset types]
    [Documentation]
    [Repository & Releases]
  GOE - Dragons House
  GOE - Ice Dino
```

- Every section and expandable branch can collapse independently. Leaf pages
  remain normal navigation links. Support keyboard and touch interaction.
- Preserve desktop rail collapse, mobile drawer, breadcrumbs, back/forward,
  selection and asset actions. Schematics is a leaf page with no child collections.
- Clicking **Library → Schematics** shows all accessible studio schematics.
  **Favorites → Schematics** shows the actor's favorite schematics;
  **Frequently Used → Schematics** shows their usage-ranked schematics.
  **Project → Schematics** shows all schematics assigned to that project directly.
  These lists retain search, tags, sorting and pagination; no collection selection
  is required to see matching assets.
- Library/type pages include all projects. Do not add a project filter to Library,
  Favorites or Frequently Used; project leaves provide the scoped lists.
- Types that support collections, initially Models & Entities, expose their trees
  grouped by project and No project; do not merge same-named folders from
  different scopes. This does not add collection trees to Schematics pages.
- Project/type pages show only that project's assets, with collections only for
  types that support them. Legacy schematic memberships never expand a project's
  results or determine which project owns a schematic.
- Favorites and Frequently Used filter by type.
  Favorite state and usage belong to the asset and actor, not its navigation path.
  Do not make copies of collection hierarchies inside personal sections.
- Persist expansion and last location per actor/studio. Include section, type,
  project and, for supported types or legacy routes, collection in location/filter/cache keys. Validate saved targets and
  fall back safely after deletion, permission loss or switching accounts.
- Upload actions capture their type and project destination, plus collection only
  for types that support it. Schematic uploads from a project go directly into
  that project's Schematics list. Navigation must not retarget queued work. A
  single file drop cannot create multiple logical model assets merely because
  several files were selected.

### Project pages

Projects and individual project names are expandable navigation branches, not
landing pages. Clicking a branch only opens/closes its children, with animated
height/opacity and a rotating chevron. Do not render project list/Overview pages.
Old project landing URLs redirect to their Schematics leaf; the old Projects URL
returns to Library. Create projects through the Projects context menu. Project
context menus provide Edit/Delete, with keyboard and touch equivalents. Edit uses
AppModal and shared fields; deletion uses ActionConfirmModal. Collapsed rail icons
open keyboard-accessible hover/click menus, including nested project/type choices.
Only supported asset types appear. Models & Entities remains hidden until built.

Documentation and Repository & Releases are future project pages, not asset
types. Their editors, Git integration, release automation and delivery workflows
need separate scope. The reference image does not authorize building them now.

## 3. Architecture: shared conventions, separate type implementations

Do not migrate all schematics into a new universal Asset model. Keep `Schematic`
as the source of truth for existing schematic metadata, bytes and retrieval.
Use a new `ModelEntity` model for the second type, and separate type-specific
models for later types when their needs justify them.

Share only the concepts that actually cross type boundaries:

| Concept | Responsibility |
| --- | --- |
| Asset reference | `{ type, id }`; stable type key plus record ID. Never a filename, path or display name. |
| Type registry | Stable key, label, icon, routes, supported actions and capability checks. |
| Project | Studio-owned project identity and descriptive metadata. |
| File record/link | Stored bytes and metadata, plus the role/path of a file within an asset. Initially used by new types. |
| Asset relation | Typed links between logical assets, distinct from file attachments. |
| Collection scope | For types supporting collections, asset type plus project or No project. Schematics uses direct project assignment and flat lists. |
| Personal state | Actor/studio/type/asset identity, favorites and successful-use metadata. |

Use a small static registry with the two enabled types. This is not a runtime
plugin system, dynamic schema builder or universal asset editor. Share existing
UI components where useful; keep type-specific upload, detail and preview logic.

### Existing code boundaries

| Current implementation | Expansion boundary |
| --- | --- |
| Frontend [routes](../../src/App.tsx), [Library](../../src/pages/library/Library.tsx), [sidebar](../../src/pages/library/LibrarySidebar.tsx) | Introduce the platform hierarchy around the existing schematic workspace. |
| [Library store](../../src/store/library_store.ts), [location helpers](../../src/pages/library/libraryLocation.ts) | Scope new trees, requests and remembered locations; retain legacy location compatibility. |
| Backend [Schematic](../../../mc-schematic-manager-server/models/schematic.js) | Preserve its identity and required file workflow. Add project support only where necessary. |
| Backend [Collection](../../../mc-schematic-manager-server/models/collection.js), [hierarchy services](../../../mc-schematic-manager-server/utils/collectionHierarchy.js) | Preserve legacy data and studio ownership guards; keep legacy routes compatible. Do not add project hierarchies or expose these trees beneath Schematics. |
| [Schematic personal state](../../../mc-schematic-manager-server/models/schematicPersonalState.js), [frontend store](../../src/store/schematic_personal_store.ts) | Keep existing records and retrieval semantics. New types use their own typed state behind the common navigation. |
| [Upload queue](../../src/components/uploads/UploadQueueHost.tsx) | Preserve session lifetime, captured destinations, review and retry behavior. Do not route model files through schematic/FAWE processing. |

## 4. Data contracts

Names below describe intended responsibilities. The linked implementation plan
defines work packages, record contracts and proposed API boundaries; finalize
exact schemas and payloads alongside the implementation of each package.

### Projects and ownership

`Project`: stable ID, `studio_id`, name, optional description/cover, timestamps and
write revision. Project lookup always checks the acting user's studio.

For new asset models, store `studio_id` and nullable `project_id` directly.
Recommended minimal extension for schematics: an optional nullable `project_id`.
Treat legacy missing values as No project. Do not add project ownership to the
legacy schematic Collection model for this expansion.
Preserve existing owner/library references and IDs; a project ID is not an
authorization substitute.

This is additive organization work, not a rewrite of schematic formats, previews
or storage. Do not infer project membership from collection names or convert
existing top-level collections automatically.

Project removal must not silently delete its assets. Initial policy: reject
deletion while assets or project-owned model/entity collections remain; let users
explicitly move/remove them first. Changing scope must validate related-file links
and any type-supported collection membership together. Legacy schematic collection
memberships remain studio-wide and do not prevent direct schematic project
assignment; they never authorize access or determine project scope.
Creation/assignment/moves and deletion share a transaction write guard; checking
project existence alone is insufficient against concurrent writers.

The implemented metadata catalog has its own activation/readiness capability;
it does not imply project-scoped schematic workflows are ready. Creation requires
a stable request key to recover safely after a lost response. Deleting an empty
project hides it and keeps a private retry tombstone; reusing the original create
key cannot resurrect it. Assignment must require an active, nondeleted project.

### Models & Entities

`ModelEntity` should contain:

- Stable ID, studio and optional project ownership.
- Name and optional description. Models/entities have no tags.
- Kind: model or entity, within the single Models & Entities browser.
- File state: planned when no files exist, populated when files are attached.
  This is not approval status or a claim that the asset is Minecraft-ready.
- Optional thumbnail; planned assets have a consistent placeholder.
- File links with a file ID, role and optional safe relative export path.
- Timestamps and write revision.

Keep type-specific metadata explicit. Do not require every model to have behavior,
sound, animation or texture files. A planned record must save without uploading
anything, without a preview and without invoking AI. Attaching/replacing files
later preserves its ID, memberships, links and favorites.

### Bone Dragon example

The browser shows **one Bone Dragon asset**. Its detail page may group the files
from the user's example by role:

| Role | Example attachment |
| --- | --- |
| Editable source | `.bbmodel` |
| Geometry | `.geo.json` |
| Textures | One or more `.png` files |
| Animation definitions | `.animation.json` |
| Animation logic | `.animation_controllers.json` |
| Rendering logic | `.render_controllers.json` |
| Client entity definition | `.entity.json` |
| Gameplay behavior | Behavior-pack JSON files |
| Sound | `.ogg` files |
| Effects | Particle JSON files |

These are optional attachment examples, not a validated pack layout or a parser
specification. Do not classify JSON solely by its extension. Allow manual roles
and relative paths first; any automatic detection needs its own format checks.
Keep uploaded bytes intact, including unfamiliar optional files.

### File storage and sharing

- New types use separate file records with stable IDs, storage keys, original
  filenames, media type, byte size and content hash. Do not embed every binary
  into the logical model record or move existing schematic binaries.
- Store new binaries/previews in the existing configured S3 bucket, under
  `studios/{studioId}/files/{fileId}` and
  `studios/{studioId}/previews/{previewId}`. Keep these prefixes private and reuse
  the current backend S3 integration. Authorize access through studio and asset
  association; a storage URL or key is not permission to download.
- Initial uploads use bounded binary multipart requests through the backend;
  downloads/previews use short-lived signed GET URLs after authorization.
  Direct browser uploads are a later optimization with separate size/checksum
  and overwrite-protection acceptance checks.
- A file may be linked by multiple assets **within the same ownership scope**.
  Role and export path belong to each link, not to the shared binary.
- File bytes are immutable. Replacing an attachment creates a new file record
  and switches that asset's link. Other assets keep their previous file unless
  the user explicitly chooses a future shared-update action.
- Deleting/unlinking an asset does not delete files still referenced elsewhere.
  Cleanup must coordinate with attachment/copy writes, not rely on an unguarded
  reference count. Do not create a user-facing version-history system for this.
- Multi-file uploads enforce configurable per-file, total-byte and file-count
  limits. Partial failures retain saved work and allow explicit retry without
  duplicating file links. Commit visible links only after storage succeeds;
  abandoned uploads have a cleanup path.
- Initial release supports file selection and explicit asset attachment. Archive
  and folder import are separate enhancements. Never execute uploaded content;
  validate export paths, prevent traversal/collisions and bound preview parsing.

Logical asset copies must be independent even if a later storage optimization
deduplicates immutable bytes. Do not build storage deduplication as an MVP dependency.

### Related assets

Use typed source/target references, a relation kind and the studio scope. Validate
that both endpoints exist and have compatible project ownership. Do not allow
mutable references across projects or from a project into No project.

Start with explicit manual links. Distinguish **uses** (needed by the asset) from
**related** (a browsing reference); do not claim automatic dependency discovery.
Show links on the asset page, with direct navigation and unavailable-state handling.

Deletion must reject removal of an asset still required by a uses link unless
those links are explicitly resolved. Optional related links can be removed with
the asset. Enforce this against concurrent relation writes as well as ordinary
requests. Moving scope must revalidate these constraints.

### Flat schematic lists, collections and personal views

- Schematics pages list assets directly under Library, Favorites, Frequently Used
  and each project. Do not implement project-specific schematic collection trees,
  collection pickers or collection destinations in the new navigation/workflows.
- Retain existing schematic Collection records, IDs, hierarchy and memberships;
  this scope change does not delete or migrate them. Keep legacy collection URLs
  compatible outside the new navigation. When restoring a legacy collection
  location into the new shell, fall back to Library → Schematics rather than
  recreate the removed branch. Collection membership never assigns a project.
- Use a typed collection model for Models & Entities. Reuse validated hierarchy
  patterns without migrating legacy schematic memberships into a generic model.
- For types supporting collections, parents and children share studio, type and scope.
  Memberships must match that scope. Preserve cycle, depth, permission and stale
  write protections, with scoped ordering revisions for new trees.
- Managed tags remain part of the existing schematic workspace. New model/entity
  records and their collections do not participate in schematic tag references.
- Keep schematic favorites, retrieval receipts, counters and rankings intact.
  New types can use an `AssetPersonalState` keyed by studio, actor kind/ID, type
  and asset ID. Do not maintain two writable personal-state records for schematics.
- For Models & Entities, count a successful file/bundle retrieval, not viewing a
  page. Define acknowledgment/retry semantics before enabling Frequently Used;
  failed/canceled retrievals must not count. Independent copies start with fresh
  personal state and never inherit another user's favorites or usage history.

## 5. Cross-project copy and schematic compatibility

Copy is an explicit operation, separate from navigating, adding to a collection
or moving within the same project. It returns new stable asset IDs.

For Models & Entities, copy the logical record, attachments and required uses
closure into the target scope. Build a source-to-destination ID map so shared
files/assets are copied once per operation, internal links are remapped, and
cycles do not recurse forever. Optional related links are copied only when their
targets are included; otherwise omit them and report that choice. Never retain
a live link back to the source scope. Informational origin metadata is allowed
but must not be required to open, edit or retrieve the copy.

Preflight the whole required closure for supported copy types and source/destination
permissions before creating records or objects. If a required relation reaches a
schematic before schematic copies are supported, reject the copy without partial
results. Do not retain the original dependency as a workaround.

Bound graph size and total bytes. Record a retry-safe operation identity and
publish a completed copy only when its required records/files are ready. On
failure, report saved/pending work and support cleanup/retry without duplicate
copies. Source edits during copying must either produce a consistent captured
version or a retryable conflict. Source deletion after success must be harmless.

### Existing schematic duplicate rule requires a separate decision

Current schematics require a file and enforce unique `(studio_id, content_hash)`
through `studio_content_hash_unique`. Two independent Schematic records containing
identical bytes cannot currently coexist in the same studio. Assigning both
projects to the same mutable schematic would violate the copy rule.

Do not silently disable that index, disguise linked records as copies, or rewrite
schematic storage to introduce projects. Before enabling schematic cross-project
copy, write and review a focused extension covering:

1. A duplicate policy that permits explicit independent copies while retaining
   duplicate protection for ordinary uploads/replacements.
2. Index/startup readiness changes, all upload/replacement writers, copy retries,
   conflicts, migration/rollback and legacy API compatibility.
3. New schematic IDs, independent edits/deletion, direct project assignment, FAWE
   retrieval and fresh personal state for copies.

After the project-organization package is implemented, schematic project assignment
will be available; cross-project schematic copying remains unavailable until its
separate extension is complete. Reject attempts clearly; never fall back to
linking the source. The new Models & Entities module can ship first.

Existing schematic creation also requires bytes and an image. Planned assets
are included initially for Models & Entities and future types designed for them.
Planned schematics need a separate additive design if requested; do not weaken
existing required fields just to make them resemble the new model. This is a
staged limit on the platform-wide planned-asset goal, not a completed feature.

## 6. Routes, queries and access

Keep current schematic URLs working, especially `/library/schematics/:schematicId`,
collection links, personal views and `/upload-schematic`. Preserve direct-entry,
overlay preview, login return and browser-history behavior. New project/type
routes may supply browsing context; the asset's stable typed reference remains
independent of its current project or filename.

Define explicit APIs per type. Share scope/reference validators and common
response conventions without creating one endpoint with unrestricted dynamic
model names. List endpoints return paginated summaries, not binaries, complete
file manifests or unbounded project graphs. Fetch details on demand.

New project/model permissions must be explicit for owners and managed users.
Use existing authentication/studio resolution, deny unsupported actions and avoid
granting model writes solely because a user can edit schematics. Reads, writes,
copy, relation changes, collection moves and file downloads all validate the
same studio/project constraints on the server. No project ACL subsystem is
required for the initial release.

Capability-gate frontend actions until the coordinated backend supports them.
Reset pending requests/caches on session changes; stale responses cannot replace
the current project's data. Preserve existing schematic services while new type
services are unavailable.

## 7. Implementation sequence

Follow the [implementation plan](studio-asset-platform-implementation.md) in order:

| Package | Deliverable |
| --- | --- |
| P0 | Inspect existing S3 setup, finalize limits/permissions/contracts and readiness plan. |
| P1 | Project APIs and scoped backend organization, preserving legacy schematic data. |
| P2 | Animated platform sidebar, project context actions and scoped schematic browsing. |
| P3 | Planned model/entity records, S3 file lifecycle, guarded sharing and cleanup. |
| P4 | Models & Entities workspace, related assets, nested collections and personal views. |
| P5 | Independent model/entity reuse with file/relation remapping and recovery. |
| P6 | Coordinated release, authenticated acceptance and operational verification. |

Each package has checkboxes and an acceptance gate in that plan. Record evidence
there as work completes. Future types, interactive model rendering and the
schematic duplicate-policy extension remain separately scoped follow-ups.

No all-types implementation, automatic pack assembly, full Bedrock validator,
production approval pipeline, automatic dependency discovery, live project sync,
release management or repository synchronization is included in the first release.

## 8. Verification and rollout requirements

During implementation, run the focused tests for each change and broaden checks
when shared schematic paths are touched. At minimum, acceptance must cover:

- Existing schematic upload/single and batch review, preview, copy, download,
  file replacement, tags, selection, favorites, usage recording and direct links.
  Preserve legacy collection data/routes without requiring their hierarchy/order/
  drag controls in the new flat schematic UI.
- Flat schematic lists in all four navigation contexts, with correct project,
  favorite and usage filters; no schematic subcollection branches or collection
  pickers/upload destinations. Legacy collection data/links remain compatible.
- Legacy schematics without project fields; scoped lists/counts and type-supported
  memberships; no automatic project assignment; stale saved locations and navigation.
- Planned-to-populated model identity; optional/multiple files; shared-file unlink
  and replacement; relation deletion/move constraints; retry-safe uploads/copies.
- Independent copy graphs with shared dependencies, cycles, mid-copy source edits,
  partial storage failures and source deletion after success.
- Cross-studio and cross-project rejection, owner/member permissions, concurrent
  writes, account changes during requests and guarded file downloads.
- Keyboard/touch navigation, independently collapsed branches and mobile layout.

Any required index/data migration needs its own inspected plan, dry run, backup,
verification and rollout/rollback instructions. Coordinate all API writers before
enabling incompatible scope or duplicate-policy changes. Do not run migrations,
change live ownership or deploy as part of drafting this roadmap.

Implementation progress is tracked in the linked implementation plan. This scope
records direction and constraints; it does not replace historical test evidence
or assert that the expanded platform already exists.
