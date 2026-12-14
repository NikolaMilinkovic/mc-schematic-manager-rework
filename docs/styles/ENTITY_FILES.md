# Entity asset files

Added: 2026-12-14. Applies to the Models & Entities creation/review dialog and
saved-file detail. Use with [shared styles](../STYLE_REFERENCE.md) and
[modal patterns](MODALS.md).

## One asset, several attachments

Models and entities are different Bedrock concepts, but this browser organizes
their related files as one logical asset. Do not require a Model/Entity category
choice. Geometry, client entity and gameplay behavior are optional attachment
roles; absent files do not make a planned record invalid.

External file drops on the Models & Entities browser open one creation dialog.
Drops on an asset detail open Add files for that asset. Capture the current project;
do not retarget the batch after navigation. Keep a multi-file Choose files action
for keyboard/touch use. Accept folder drops and native Choose folder input, preserving their root and nested paths.

## Surfaces and controls

- Use AppModal and its semantic title/field classes. File review uses `xl`; keep
  content in a bounded scroll area with Save/Cancel outside that area. Cancel, close and Escape
  discard unsaved changes immediately; pending saves block dismissal.
- Reuse card and side-panel input mixins. Use existing neutral surfaces, accent
  outlines and focus tokens. No separate palette for file extensions or categories.
- File selection uses a flat list of compact native buttons with filename and transfer state.
  Selected rows use the accent border; errors use the shared Alert pattern.
- Review has file list left and a large selected-file preview right. On
  narrow screens stack them and bound list height. Long filenames/paths wrap.
- Role selection and role inference are deferred. Import has no role or export-path
  fields. Paths come from the chosen files/folders and can be changed through Move file
  after import; new uploads use the neutral compatibility role internally.
- Reserved file intents freeze role/path. A failed or uncertain upload stays
  visible with an explicit retry/cancel. Confirmed attachments remain saved.

## Previews and actions

- PNG uses a token-based checkerboard, fit/pixel-view control and bounded image
  dimensions. Text/JSON/source previews use escaped read-only text. Supported OGG
  uses native audio controls with no autoplay.
- Unsupported or oversized files show a clear fallback and retain their original
  bytes for download. Do not promise interactive model/animation rendering.
- Saved attachments use their relative paths to form a folder tree, with one shared selected-file preview.
  Omit role-section headings and repeated file-count banners.
  Fetch originals only with download permission. Pause/dispose media and revoke
  object URLs on selection change, close or account change.
- Preview does not count as successful retrieval. New personal usage/ZIP features
  remain separately gated until their receipt/export implementation exists.

## Review evidence

Mock-backed desktop/mobile checks cover multi-file creation, path preservation, read-only
JSON preview, partial failure/retry, one asset ID, sequential attachment revisions,
saved-file preview and no mobile overflow. Existing schematic global drop remains
covered separately. Later interactive model rendering, replacement controls
and thumbnail recipes need an extension to this guide when implemented.


## Library style alignment (2026-12-14)

Asset cards retain the existing top image/placeholder and name. Edit/Delete use
schematic overlay icon buttons at the image's bottom-right; remove the text
button footer. Rows and detail actions use equal 36px icon hit areas with the schematic muted/danger mixins. Overlay actions share `card-image-action()` with schematic cards, including their black surface and hover/press scale transitions. Place them bottom-right with 0.5rem bottom/right insets and 2px spacing (visible edges stay within 1rem, including scale); only the targeted action animates. Secondary file controls use the shared surface button recipe.

Search updates after the same 350 ms delay as Browse Schematics, without Enter.
Search, sort and the 36px schematic card/row toggles share one toolbar row on desktop;
mobile wraps them while keeping controls reachable. Use the original toggle classes,
icons, selected border, colors and spacing rather than a second button recipe.

Review and saved-file panes share EntityFileSplit: native pointer capture for mouse/
touch drag, focusable separator with Left/Right/Home/End, double-click reset and
per-account saved proportions. The separator is bounded; narrow containers stack
panes without horizontal overflow. No splitter dependency is needed for two panes.

Modal entry is centralized in AnimatedModal; no model-specific CSS animation.
Checks cover actual pane geometry, card icon hit targets, implicit search, first-mount
confirmation motion, reduced motion, desktop/mobile layout and preserved upload recovery.


## Folder workspace and latest layout

The asset title belongs above the left file tree, separated by the shared border.
Keep Back as a chevron icon in the top toolbar. Asset Edit/Delete sit at its right;
Delete is last. The preview header has filename/size and Download at the far right. File deletion
is available through the context menu; keep the preview free of a trash button. Saved text previews fill the remaining
workspace and scroll internally; tall PNGs fit that same area. Pixel view retains
native image dimensions and scrolls. Modal review remains bounded by its content
scroll area. File/folder pickers are compact footer controls.

Folder rows use file/folder/chevron icons and collapse independently. Context menus
reuse `schematic-context-menu`, including keyboard ContextMenu/Shift+F10 and a
File actions button for touch/keyboard discovery. Root supports New folder and
Add files here; folder menus add New subfolder and Remove folder; file menus offer
Move file. Remove folder is disabled while descendants or uploads remain. Create
and Move use AppModal; deletion uses the shared animated confirmation modal.

Store attachment paths relative to the asset, preserving nested directories.
Explicit folders persist even when empty; parent directories are inferred for
file paths and created for manually added nested folders. Add files here and
file drops onto folder rows prefill that directory. Review shows the relative path as read-only file information. Moving a saved file changes its path without
copying or uploading bytes. GitHub sync is future work; it can map repository paths
onto this same folder/path contract. No GitHub-specific controls are exposed yet.

Cancel closes creation, editing and file-review dialogs immediately, clearing local
drafts. Already saved assets/files remain saved; unfinished server uploads remain
recoverable. Pending writes still block dismissal until their outcome is known.


## File loading and in-memory lifetime

Opening an asset with download permission loads every original in one streamed
`GET /model-entities/:id/files?revision=...` response. Multipart carries a manifest
and binary file parts without base64 expansion or a new archive dependency. The
browser validates asset/revision, IDs, exact sizes, count and aggregate memory
limit before publishing its Blob map. Preview selection and individual downloads
read that map; they issue no additional API/storage requests. Unsupported preview
formats remain cached/downloadable as original bytes.

Keep the cache scoped to the open asset view. Abort incomplete loads, clear Blobs
and revoke download/preview URLs when leaving or changing account. Reopening or
changing asset contents loads a fresh bundle. Failed loads show explicit Retry;
switching selection does not silently retry. Asset opening and preview switches show no loading spinner; keep the preview area stable during brief decoding. Never request originals without the
asset download grant. Saved assets/files retain the existing per-asset byte limit.


## Moving files by dragging

Edit-authorized file rows are draggable. Folder rows and their contents accept
internal file drops; highlight the nearest folder using shared accent tokens.
Root drops target the whole list area; highlight only its full border, never the
asset title. Keep folder-row highlighting for drops into a folder. Keep
external OS-file drops on the existing upload/review workflow.

Persist confirmed moves through the existing revision-guarded attachment-path
endpoint. Preserve the filename and selected preview; expand destination folders.
Dropping in the current folder is a no-op. Reject collisions/stale revisions with
a visible error and explicit Reload files action; never overwrite another file.
Update confirmed path/revision metadata in place. Cache identity depends on immutable
attachment IDs/sizes, so path-only moves retain all in-memory originals and perform
no upload or bundle refetch. Context-menu Move file remains the keyboard/touch path.


## Importing folders

Choose folder uses a native directory input. Directory drops recursively enumerate
all reader batches, preserving the selected root, subfolders and original filenames.
Directory drops also preserve empty directories; native picker files provide their
browser-supplied relative paths. Folder imports inside an existing folder retain
that destination prefix. Choose files and Choose folder share a compact footer row.

Review shows full file paths without a separate folder summary. Enforce the
existing file-count/size limits plus the 100-folder limit before staging. Reject
unsafe paths; skip occupied paths and repeated selections while importing new files.
Create missing folder paths before uploading, reusing revision-guarded folder CRUD.
Reload on explicit retry, skip confirmed folders and preserve existing upload
identities. Empty folder-only drops can be saved too. Cancel discards the local
selection immediately; it does not remove previously confirmed content.


## Compact import review and duplicate paths

Add-files mode has no asset name/description form, role controls, editable export
path or Included folders section. Keep only the file list and a large read-only
preview above the footer. Creation/edit metadata remain in their own applicable
form state. Footer groups compact file/folder pickers and queued-file removal with
Cancel/Upload and a small skipped-file status. On mobile keep Cancel/Upload together.

Compare normalized relative paths case-insensitively, matching server collision
rules. Reuse existing folders, skip existing file paths and repeated staged paths,
and import all remaining files. Never replace content because its filename/path
matches. Recheck the live asset before saving; when another writer occupies a path,
skip that item and continue at the confirmed revision. Other upload failures retain
the existing explicit retry/cancel flow. An entirely duplicate batch is a clear
no-op with Upload disabled.

File context menus include Delete file. It opens the same animated, revision-guarded
confirmation as the preview trash action and targets the clicked file independently
of the selected preview. Folder Remove and file Move controls remain unchanged.


## File-manager selection and editing

Import rows have a fixed minimum height, do not shrink, and show one-line filenames
with ellipsis and the full path in their title/accessible label. Scroll large batches
rather than squeezing text into overlapping rows. Tree filenames and preview titles
also truncate where needed.

File context menus expose Edit file (rename), Move, Download, Delete and Select/
Deselect. Folder context menus expose Edit folder (rename), including descendants.
All menus include Collapse all; file actions remain permission-aware. Read-only
actors can select, collapse and download where granted, while edit/delete controls
remain hidden. The preview header exposes only Download.

Plain click selects one file and previews it. Plain folder click selects and toggles
expansion; modified clicks select without changing expansion. Ctrl/Cmd-click toggles
files or folders; Shift-click selects the range in current visible row order;
Ctrl/Cmd+Shift adds that range. Ctrl/Cmd+A selects visible rows. Context Select extends
selection. Clear selection uses the SquareOff icon and clears the range anchor.
Right-clicking a selected row targets its selection; an unselected row targets only
itself. Selected items drag together and support context Move, Delete and Download.
Show selection count for multiple files or any selected folder.

Folder actions include all descendants, including collapsed files and empty folders.
Selecting both an ancestor and descendant processes that subtree once. Moves preserve
relative paths and empty directories, reject merges, and update selection paths in
place. Folder ZIP downloads preserve directory entries and use cached file bytes.

Batch moves/deletes use one guarded transaction and never partially apply a
conflicting selection. Folder renames update descendant paths in that same way,
retaining original file IDs and cached bytes. Destination collisions or unfinished
uploads block ambiguous renames. Multi-download builds one ZIP from cached Blobs,
preserving full relative paths; individual context downloads use the cached original.
JSZip 3.10.1 was already installed transitively and is now declared directly.
