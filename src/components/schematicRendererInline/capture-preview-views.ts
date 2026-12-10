import { waitForUploadVisibility } from "../../lib/uploadVisibility";
import type { SchematicRenderer } from "schematic-renderer";

export async function capturePreviewViews(
  renderer: SchematicRenderer,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
): Promise<Blob[]> {
  signal.throwIfAborted();
  const manager = renderer.renderManager;
  const bounds = renderer.schematicManager?.getGlobalTightWorldBox();
  if (!manager || !bounds || bounds.isEmpty()) {
    throw new Error("No visible schematic is available for generating details.");
  }
  const camera = renderer.cameraManager.activeCamera.camera.clone();
  const center = bounds.getCenter(camera.position.clone());
  const radius = Math.max(bounds.getSize(camera.position.clone()).length() / 2, 0.5);
  const aspect = canvas.width / canvas.height;
  let distance = radius * 3;
  if (camera.isPerspectiveCamera) {
    camera.fov = 45;
    camera.aspect = aspect;
    const halfFov = Math.min(Math.PI / 8, Math.atan(Math.tan(Math.PI / 8) * aspect));
    distance = radius / Math.sin(halfFov) * 1.15;
  } else if (camera.isOrthographicCamera) {
    const halfHeight = radius * 1.15 * Math.max(1, 1 / aspect);
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
  }
  camera.zoom = 1;
  camera.near = Math.max(radius / 1000, 0.01);
  camera.far = distance + radius * 4;
  camera.updateProjectionMatrix();
  const snapshot = document.createElement("canvas");
  // Bound AI image input independently of modal size or device pixel ratio.
  // The saved thumbnail still uses the full preview resolution.
  const scale = Math.min(1, 512 / Math.max(canvas.width, canvas.height));
  snapshot.width = Math.max(1, Math.round(canvas.width * scale));
  snapshot.height = Math.max(1, Math.round(canvas.height * scale));
  const context = snapshot.getContext("2d");
  if (!context) throw new Error("Could not prepare images for generating details.");
  const images: Blob[] = [];
  for (const [yaw, elevation] of [[45, 30], [165, 30], [285, 55]]) {
    await waitForUploadVisibility(signal);
    const azimuth = yaw * Math.PI / 180;
    const pitch = elevation * Math.PI / 180;
    camera.position.copy(center).add(center.clone().set(
      Math.cos(azimuth) * Math.cos(pitch),
      Math.sin(pitch),
      Math.sin(azimuth) * Math.cos(pitch),
    ).multiplyScalar(distance));
    camera.lookAt(center);
    camera.updateMatrixWorld();
    try {
      // A separate camera leaves orbit controls and the user's framing intact.
      manager.renderer.render(renderer.sceneManager.scene, camera);
      context.fillStyle = "#101215";
      context.fillRect(0, 0, snapshot.width, snapshot.height);
      context.drawImage(canvas, 0, 0, snapshot.width, snapshot.height);
    } finally {
      // Restore the visible frame before yielding to the browser.
      manager.render();
    }
    const image = await new Promise<Blob>((resolve, reject) => {
      snapshot.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Could not capture images for generating details."));
      }, "image/jpeg", 0.82);
    });
    signal.throwIfAborted();
    images.push(image);
  }
  return images;
}
