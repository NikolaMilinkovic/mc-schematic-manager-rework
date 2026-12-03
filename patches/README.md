# Renderer cleanup patch

`schematic-renderer+1.1.25.patch` fixes resource leaks when a preview closes:

- Terminate mesh workers and remove loaded schematics.
- Stop schematic property polling and dispose meshes even if a build rejects.
- Dispose the render manager, including its GPU resources and context listeners.
- Retain and remove resize and region interaction listeners.
- Remove the renderer reference attached to the canvas.
- Stop initialization at async boundaries after disposal, including a late
  IndexedDB connection or texture load.
- Expose `initializationPromise` so callers can wait for complete setup and
  receive initialization errors.
- Handle partial initialization and repeated disposal safely.
- Reject pending mesh batches and discard late mesh results after closing.
- Propagate worker error messages, runtime errors, and unreadable responses to
  pending mesh builds instead of leaving them unresolved.
- Support `rendererOptions` for a pixel-ratio cap, antialiasing, and drawing-buffer
  preservation. Defaults preserve the dependency's existing behavior.
- Use `cancelAnimationFrame` when waking the adaptive render loop.
- Ignore tiny camera damping residue when deciding whether rendering is idle.

The patch covers the ES bundle used by Vite and the matching unbundled modules.
The app does not use the CommonJS/UMD bundle.

`npm install` and `npm ci` apply the patch through `postinstall`. Keep the renderer
version pinned until the fixes are available upstream. When upgrading, review
cleanup in the new version and regenerate or remove the patch. Restart Vite with
`npm run dev -- --force` after changing the patch to refresh optimized dependencies.

The preview modal aborts its requests, waits, and timers on close or failure. Its
loader accepts an `AbortSignal`, forwarded to `customFetch` by both preview entry
points. Cleanup belongs to each open cycle so a canceled load cannot dispose a
newly opened renderer.

The modal targets 60 FPS during interaction and 20 FPS after one second idle,
keeping animated textures moving. It caps pixel ratio at 1.5, keeps antialiasing,
and disables drawing-buffer preservation. The cap also applies before context
creation and updates when display pixel ratio changes on resize.

Schematic download runs alongside renderer initialization. Once
`initializationPromise` resolves, pack and schematic-manager readiness are checked
directly. Restored enabled packs reuse the existing atlas cache; the modal only
downloads the fallback ZIP if no enabled or reusable local pack exists. One
completed fallback Blob is cached for the page session, while GPU resources and
workers are still released on close. Browse no longer downloads the ZIP on mount.
If pack loading rejects, its cached Blob is evicted so reopening can download a
repaired pack. A late rejection only evicts that same Blob, never a newer cached
replacement.

Both preview components now await initialization and validate textures through
`preview-resources.ts`. A fixed-color canvas check detects unreliable extraction
before reading the atlas. With reliable reads, a missing/transparent atlas clears
only derived atlas caches and rebuilds from the enabled pack ZIPs. With blocked or
altered reads, the asset loader disables pixel-atlas caching and rebuilds directly
from pack images; validation checks the live atlas dimensions instead of trusting
unreliable extracted pixels. Resource packs and schematic files are retained.
This recovery is app code; it does not change the dependency patch.

`insetPreviewAtlasUVs` prepares the public asset-loader UV lookup before meshes
are built in both preview paths. Edge-aligned UVs can sample transparent atlas
padding, producing dark seams across floors. The preview samples half a texel
inside each texture rectangle. Cached rectangles and pack images remain intact;
the wrapper follows rebuilt atlas dimensions without accumulating insets. Review
this workaround if an upgraded Cubane already samples texel centers.

The generated 40×40 white-concrete fixture `tests/fixtures/preview-floor.schem`
reproduces the problem. Browser checks verify texel-center UVs in saved/inline
previews. A read-only Sand Stone Palette comparison also showed fewer dark seams.
This is a texture-sampling fix, not a wireframe or shadow toggle.

Schematic image forms preserve original uploaded bytes instead of canvas JPEG
conversion. BlurHash uses a neutral fallback when extraction is unreliable.
This avoids saving randomized canvas data as an image. Existing corrupted saved
thumbnails cannot be reconstructed and require their original image selected
again. Original image sizes remain subject to the existing API request limits.

After parsing, the modal awaits the schematic's `getMeshes()` completion promise
once, including progressive uploads. Builds have a two-minute deadline and report
their original failures. A timeout stops the preview without rebuilding the atlas
or loading the file again. Empty results show an informational message and release
renderer resources. Missing `BlockEntities` repair still retries parsing once.

The modal traps keyboard focus, closes on Escape, and returns focus after its exit
animation. Failed loads can be retried in place; each attempt owns its renderer
and cancellation signal. Reset view reframes a ready schematic. Loading text is
user-facing; exact failed stages and original errors remain in expandable
technical details and console logs.

The preview uses a dim overlay without backdrop blur. Collection details draw
their gold/cyan accents as static background gradients, replacing animated,
blurred, screen-blended glow layers. This avoids the same compositing cost during
both preview interaction and normal page scrolling.

Run `npm run test:preview` for cancellation and timeout helper regression tests
(Node.js 22.6+). Browser checks should also cover closing during initialization,
pack download, schematic download, and mesh building; rapid close/reopen; and
load failures followed by reopening.

`npm run test:preview:browser` uses the local preview/Puppeteer setup documented
for the Library browser suite. Every API is mocked. It covers fresh and corrupted
atlas caches, simulated blocked pixel reads in saved and inline previews, and
byte-exact schematic image upload with canvas export disabled. The ten-block
fixture in `tests/fixtures/preview-blocks.schem` was generated locally; it contains
no user asset data. Browser artifacts are written to a temporary directory.
