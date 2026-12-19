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
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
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

export const MAX_CLOUD_IMAGE_BASE64_LEN = 200_000; // <= ~150 KB binary JPEG ceiling

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode image as base64'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Failed to read JPEG blob'));
    reader.readAsDataURL(blob);
  });
}

function reencodeRgbaToJpegBlob(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  quality: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Canvas 2D context unavailable'));
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to re-encode JPEG'))),
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Encodes an already-resized, EXIF-stripped PreparedPlateImage to base64 JPEG
 * guaranteed to fit within the <=150 KB (~200k base64 chars) cloud payload ceiling.
 */
export async function encodePreparedImageToBase64(image: PreparedPlateImage): Promise<string> {
  let base64 = await blobToBase64(image.blob);
  if (base64.length <= MAX_CLOUD_IMAGE_BASE64_LEN) {
    return base64;
  }

  for (const q of [0.72, 0.58, 0.45]) {
    const smallerBlob = await reencodeRgbaToJpegBlob(image.rgba, image.width, image.height, q);
    base64 = await blobToBase64(smallerBlob);
    if (base64.length <= MAX_CLOUD_IMAGE_BASE64_LEN) {
      return base64;
    }
  }

  throw new Error('Compressed plate image exceeds 150 KB cloud limit');
}
