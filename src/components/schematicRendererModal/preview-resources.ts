import { waitForPreviewTask } from "./preview-lifecycle.ts";
import { canReadCanvasPixels } from "../../lib/canvasReadback.ts";

export const DEFAULT_RESOURCE_PACK_PATH = "/vendor/vanilla-resource-pack.zip";

let vanillaResourcePack: Blob | undefined;

type AtlasUV = { u: number; v: number; width: number; height: number };
const insetLoaders = new WeakSet<object>();

export function insetPreviewAtlasUVs(loader: {
  getTextureAtlas: () => { image?: { width: number; height: number } } | null;
  getTextureUV: (path: string) => AtlasUV | null;
}): void {
  if (insetLoaders.has(loader)) return;
  const getTextureUV = loader.getTextureUV.bind(loader);
  // Cubane maps face corners onto texel edges, where nearest sampling can pick
  // transparent atlas padding. Sample inside the first/last texel instead.
  // Keep cached UV rectangles untouched and consult the current atlas dimensions.
  loader.getTextureUV = (path) => {
    const uv = getTextureUV(path);
    const image = loader.getTextureAtlas()?.image;
    if (!uv || !image || !(image.width > 0) || !(image.height > 0)) return uv;
    const x = Math.min(0.5 / image.width, uv.width / 2);
    const y = Math.min(0.5 / image.height, uv.height / 2);
    return {
      u: uv.u + x,
      v: uv.v + y,
      width: uv.width - 2 * x,
      height: uv.height - 2 * y,
    };
  };
  insetLoaders.add(loader);
}

type PreviewAtlasLoader = {
  getTextureAtlas: () => {
    image?: {
      width: number;
      height: number;
      getContext: (context: "2d") => {
        getImageData: (
          x: number,
          y: number,
          width: number,
          height: number,
        ) => {
          data: Uint8ClampedArray;
        };
      } | null;
    };
  } | null;
  clearAtlasCache: () => Promise<void>;
  disableCache: () => void;
};

function hasVisibleAtlas(loader: PreviewAtlasLoader): boolean {
  try {
    const image = loader.getTextureAtlas()?.image;
    if (!image || image.width <= 0 || image.height <= 0) return false;
    const pixels = image
      .getContext("2d")
      ?.getImageData(0, 0, image.width, image.height).data;
    if (!pixels || pixels.length !== image.width * image.height * 4)
      return false;
    for (let index = 3; index < pixels.length; index += 4) {
      if (pixels[index] > 0) return true;
    }
  } catch {
    // An unreadable cached atlas also needs rebuilding from the loaded packs.
  }
  return false;
}

export async function ensurePreviewTextures(
  renderer: {
    cubane: { getAssetLoader: () => PreviewAtlasLoader };
    packs: { rebuildPackAtlas: () => Promise<void> };
  },
  signal: AbortSignal,
  readbackReliable = canReadCanvasPixels(),
): Promise<void> {
  signal.throwIfAborted();
  const loader = renderer.cubane.getAssetLoader();
  if (readbackReliable && hasVisibleAtlas(loader)) return;

  // When extraction is blocked, cached pixels and our validator are both
  // untrustworthy. Draw from original pack images without reading them back.
  if (!readbackReliable) loader.disableCache();

  // Cubane trusts cached RGBA without checking alpha. Empty pixels hide every
  // textured block while fallback wireframes remain visible. Keep pack ZIPs;
  // discard only derived atlases, then rebuild before constructing any meshes.
  await waitForPreviewTask(loader.clearAtlasCache(), signal);
  signal.throwIfAborted();
  await waitForPreviewTask(
    renderer.packs.rebuildPackAtlas(),
    signal,
    60000,
    "Rebuilding preview textures timed out after 60s",
  );
  signal.throwIfAborted();
  const image = loader.getTextureAtlas()?.image;
  if (
    !image ||
    image.width <= 0 ||
    image.height <= 0 ||
    (readbackReliable && !hasVisibleAtlas(loader))
  ) {
    throw new Error(
      "Preview textures could not be loaded. Try reopening the preview.",
    );
  }
}

export async function loadVanillaPreviewPack(
  signal: AbortSignal,
): Promise<Blob> {
  signal.throwIfAborted();
  if (vanillaResourcePack) return vanillaResourcePack;

  const response = await fetch(DEFAULT_RESOURCE_PACK_PATH, { signal });
  if (!response.ok) {
    throw new Error(
      `Resource pack not found at ${DEFAULT_RESOURCE_PACK_PATH} (HTTP ${response.status}).`,
    );
  }

  const blob = await response.blob();
  signal.throwIfAborted();
  // Cache only a completed download; canceling one preview cannot poison later opens.
  vanillaResourcePack = blob;
  return blob;
}

export async function loadPreviewPack(
  packs: { loadPackFromBlob: (blob: Blob, name: string) => Promise<string> },
  blob: Blob,
): Promise<string> {
  try {
    return await packs.loadPackFromBlob(blob, "local-vanilla");
  } catch (error) {
    // A failed or late load must only evict the Blob it actually used.
    if (vanillaResourcePack === blob) vanillaResourcePack = undefined;
    throw error;
  }
}
