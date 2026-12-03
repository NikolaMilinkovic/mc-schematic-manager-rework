import { encode } from "blurhash";
import { canReadCanvasPixels } from "./canvasReadback";

export async function compressImage(
  file: File,
  quality = 0.8,
  maxSize = 1920,
): Promise<File> {
  // Never serialize randomized/blocked canvas pixels into a stored image.
  if (!canReadCanvasPixels()) return file;
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);

      const canvas = document.createElement("canvas");
      let { width, height } = img;

      if (width > maxSize || height > maxSize) {
        if (width > height) {
          height = Math.round((height * maxSize) / width);
          width = maxSize;
        } else {
          width = Math.round((width * maxSize) / height);
          height = maxSize;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas 2D context unavailable"));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error("Image compression failed"));
            return;
          }
          resolve(new File([blob], file.name, { type: blob.type }));
        },
        "image/jpeg",
        quality,
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image"));
    };

    img.src = url;
  });
}

export async function encodeToBlurHash(
  file: File,
): Promise<{ blurHash: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(url);

      const fallback = () =>
        resolve({
          blurHash: encode(
            new Uint8ClampedArray([16, 18, 21, 255]),
            1,
            1,
            1,
            1,
          ),
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      if (!canReadCanvasPixels()) {
        fallback();
        return;
      }

      const thumbSize = 32;
      const canvas = document.createElement("canvas");
      canvas.width = thumbSize;
      canvas.height = thumbSize;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        fallback();
        return;
      }

      try {
        ctx.drawImage(img, 0, 0, thumbSize, thumbSize);
        const imageData = ctx.getImageData(0, 0, thumbSize, thumbSize);
        const blurHash = encode(imageData.data, thumbSize, thumbSize, 4, 4);
        resolve({
          blurHash,
          width: img.naturalWidth,
          height: img.naturalHeight,
        });
      } catch {
        // A valid original image must remain uploadable if extraction fails.
        fallback();
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for blurhash encoding"));
    };

    img.src = url;
  });
}
