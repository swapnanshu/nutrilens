/**
 * Client-side image capture, <=512px downscaling, and EXIF stripping via HTML <canvas>.
 * Raw original images are never persisted to IndexedDB or cloud storage.
 */

export const MAX_VISION_DIMENSION = 512;
export const DEFAULT_JPEG_QUALITY = 0.85;

export interface PreparedPlateImage {
  /** EXIF-stripped JPEG Blob (<=512px max dimension). */
  blob: Blob;
  /** Ephemeral object URL for Confirm Sheet 48x48 thumbnail; caller must revoke on dispose. */
  previewUrl: string;
  /** Output width in pixels (<=512). */
  width: number;
  /** Output height in pixels (<=512). */
  height: number;
  /** Raw RGBA pixel buffer from the resized canvas (for on-device SigLIP RawImage). */
  rgba: Uint8ClampedArray;
}

export function computeScaledDimensions(
  srcWidth: number,
  srcHeight: number,
  maxDim = MAX_VISION_DIMENSION,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(srcWidth));
  const safeH = Math.max(1, Math.round(srcHeight));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxDim) {
    return { width: safeW, height: safeH };
  }
  const scale = maxDim / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  };
}

function drawAndExportCanvas(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  maxDim = MAX_VISION_DIMENSION,
  quality = DEFAULT_JPEG_QUALITY,
): Promise<PreparedPlateImage> {
  const { width, height } = computeScaledDimensions(srcWidth, srcHeight, maxDim);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return Promise.reject(new Error('Canvas 2D context unavailable'));
  }

  // Drawing onto a fresh canvas strips all EXIF/GPS/camera metadata automatically.
  ctx.drawImage(source, 0, 0, width, height);
  const imageData = ctx.getImageData(0, 0, width, height);

  return new Promise<PreparedPlateImage>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode plate image as JPEG'));
          return;
        }
        const previewUrl = URL.createObjectURL(blob);
        resolve({
          blob,
          previewUrl,
          width,
          height,
          rgba: imageData.data,
        });
      },
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Captures the current live video frame, downscales to <=512px, strips EXIF, and returns
 * both an ephemeral JPEG blob/preview URL and RGBA pixels for Tier 2 SigLIP.
 */
export async function preparePlateImageFromVideo(
  video: HTMLVideoElement,
  maxDim = MAX_VISION_DIMENSION,
): Promise<PreparedPlateImage> {
  const srcWidth = video.videoWidth || 640;
  const srcHeight = video.videoHeight || 480;
  return drawAndExportCanvas(video, srcWidth, srcHeight, maxDim);
}

/**
 * Loads a local image File/Blob (e.g., gallery photo fallback), downscales to <=512px,
 * strips EXIF via <canvas>, and returns RGBA pixels + ephemeral preview URL.
 */
export async function preparePlateImageFromBlob(
  file: Blob,
  maxDim = MAX_VISION_DIMENSION,
): Promise<PreparedPlateImage> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    try {
      return await drawAndExportCanvas(bitmap, bitmap.width, bitmap.height, maxDim);
    } finally {
      bitmap.close();
    }
  }

  const tempUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode selected image'));
      el.src = tempUrl;
    });
    return await drawAndExportCanvas(img, img.naturalWidth, img.naturalHeight, maxDim);
  } finally {
    URL.revokeObjectURL(tempUrl);
  }
}

export function revokePreparedPlateImage(image: PreparedPlateImage | null | undefined): void {
  if (image?.previewUrl) {
    URL.revokeObjectURL(image.previewUrl);
  }
}
