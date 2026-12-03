const loadingMessages: Record<string, string> = {
  "loading-resource-pack": "Loading block textures...",
  "validating-resource-packs": "Preparing block textures...",
  "validating-textures": "Preparing block textures...",
  "fetching-schematic": "Downloading schematic...",
  "loading-schematic": "Reading schematic...",
  "repairing-schematic": "Preparing schematic...",
  "loading-schematic-retry": "Reading schematic...",
  "waiting-mesh-build":
    "Building 3D preview... Large schematics can take up to 2 minutes.",
  "focusing-camera": "Setting up the view...",
};

export function getPreviewLoadingMessage(stage: string): string {
  return Object.hasOwn(loadingMessages, stage)
    ? loadingMessages[stage]
    : "Preparing 3D preview...";
}

export function getPreviewErrorMessage(stage: string): string {
  if (
    stage === "loading-resource-pack" ||
    stage === "validating-resource-packs" ||
    stage === "validating-textures"
  ) {
    return "Could not load block textures. Try again.";
  }
  if (stage === "fetching-schematic") {
    return "Could not download this schematic. Try again.";
  }
  if (stage === "waiting-mesh-build") {
    return "Could not build this preview. Try again or use a smaller schematic.";
  }
  if (
    stage === "loading-schematic" ||
    stage === "loading-schematic-retry" ||
    stage === "repairing-schematic"
  ) {
    return "Could not read this schematic. Try again or choose another file.";
  }
  return "Could not load the 3D preview. Try again.";
}
