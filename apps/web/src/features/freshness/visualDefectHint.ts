import {
  EXPERIMENTAL_PRODUCE_CAVEAT,
  getRawProduceGuide,
  isAllowedRawProduceId,
  type RawProduceId,
} from '@nutrilens/shared';

export type VisualDefectLevel =
  | 'no_obvious_defect'
  | 'possible_bruising_browning'
  | 'possible_mould_or_rot';

export interface VisualDefectMetrics {
  darkPatchPct: number;
  mouldLikePct: number;
  browningPct: number;
}

export interface VisualDefectHintResult {
  produceId: RawProduceId;
  produceName: string;
  badge: 'Experimental';
  level: VisualDefectLevel;
  headline: string;
  detail: string;
  caveat: typeof EXPERIMENTAL_PRODUCE_CAVEAT;
  metrics: VisualDefectMetrics;
}

function rgbToHsv(r: number, g: number, b: number): { h: number; s: number; v: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = ((gn - bn) / d) % 6;
    } else if (max === gn) {
      h = (bn - rn) / d + 2;
    } else {
      h = (rn - gn) / d + 4;
    }
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

/**
 * Pure, deterministic on-device visual defect heuristic strictly restricted
 * to the 15 allowed raw produce items (PRD §4.4, AGENTS.md #5).
 * Analyzes the central 70% crop to flag only high-confidence visible surface
 * mould, severe dark rot/bruising, or heavy browning. Never makes bacterial
 * or internal spoilage claims.
 */
export function analyzeRawProducePixels(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  produceId: string,
): VisualDefectHintResult {
  if (!isAllowedRawProduceId(produceId)) {
    throw new Error(
      `Visual defect hints are strictly limited to the 15 raw produce items (received "${produceId}").`,
    );
  }
  if (width <= 0 || height <= 0 || rgba.length < width * height * 4) {
    throw new Error('Invalid image pixel buffer for produce inspection.');
  }

  const guide = getRawProduceGuide(produceId);
  const xStart = Math.floor(width * 0.15);
  const xEnd = Math.max(xStart + 1, Math.ceil(width * 0.85));
  const yStart = Math.floor(height * 0.15);
  const yEnd = Math.max(yStart + 1, Math.ceil(height * 0.85));

  let sampled = 0;
  let darkCount = 0;
  let mouldCount = 0;
  let brownCount = 0;

  for (let y = yStart; y < yEnd; y += 1) {
    for (let x = xStart; x < xEnd; x += 1) {
      const idx = (y * width + x) * 4;
      const r = rgba[idx] ?? 0;
      const g = rgba[idx + 1] ?? 0;
      const b = rgba[idx + 2] ?? 0;
      const a = rgba[idx + 3] ?? 255;
      if (a < 128) continue;

      sampled += 1;
      const { h, s, v } = rgbToHsv(r, g, b);

      // High-confidence dark necrotic/bruised patches (higher tolerance for naturally dark-skinned produce)
      const isSevereDark =
        guide.defect_profile === 'dark_skin'
          ? v < 0.10 && s < 0.35
          : v < 0.18 && s < 0.45;
      if (isSevereDark) {
        darkCount += 1;
      }

      // Fuzzy pale grey/white or dusty blue-green surface mould signature
      const isPaleFuzzyGrey = v >= 0.56 && v <= 0.88 && s <= 0.12 && Math.abs(r - g) < 16 && Math.abs(g - b) < 16;
      const isBlueGreenMould = h >= 135 && h <= 205 && s >= 0.14 && s <= 0.55 && v >= 0.30 && v <= 0.80;
      if (isPaleFuzzyGrey || isBlueGreenMould) {
        mouldCount += 1;
      }

      // Dull brown/ochre yellowing/rot on green leafy or light-flesh produce
      const isBrowning =
        (guide.defect_profile === 'green_leafy' || guide.defect_profile === 'light_flesh') &&
        h >= 15 &&
        h <= 46 &&
        s >= 0.25 &&
        s <= 0.78 &&
        v >= 0.18 &&
        v <= 0.52;
      if (isBrowning) {
        brownCount += 1;
      }
    }
  }

  const denom = Math.max(1, sampled);
  const darkPatchPct = Math.round((darkCount / denom) * 1000) / 10;
  const mouldLikePct = Math.round((mouldCount / denom) * 1000) / 10;
  const browningPct = Math.round((brownCount / denom) * 1000) / 10;

  let level: VisualDefectLevel = 'no_obvious_defect';
  let headline = 'No obvious high-confidence surface defect detected';
  let detail = `Still check ${guide.name.toLowerCase()} by touch and smell using the sensory checklist.`;

  if (mouldLikePct >= 14 || darkPatchPct >= 26) {
    level = 'possible_mould_or_rot';
    headline = 'Possible visible surface mould or severe rot detected';
    detail = `High-contrast grey/fuzzy or deep dark surface patches observed (${Math.max(mouldLikePct, darkPatchPct)}% of center). Inspect closely and discard if slimy, fuzzy, or sour-smelling.`;
  } else if (darkPatchPct >= 14 || browningPct >= 22) {
    level = 'possible_bruising_browning';
    headline = 'Possible heavy bruising or browning detected';
    detail = `Noticeable darkened or browned surface area observed (${Math.max(darkPatchPct, browningPct)}% of center). Check firmness, stem, and odour before deciding.`;
  }

  return {
    produceId,
    produceName: guide.name,
    badge: 'Experimental',
    level,
    headline,
    detail,
    caveat: EXPERIMENTAL_PRODUCE_CAVEAT,
    metrics: {
      darkPatchPct,
      mouldLikePct,
      browningPct,
    },
  };
}

/**
 * Downscales a raw produce image blob to <=256px via <canvas> (stripping EXIF,
 * keeping photo strictly in ephemeral memory) and runs on-device defect scoring.
 */
export async function inspectRawProduceBlob(
  blob: Blob,
  produceId: RawProduceId,
): Promise<VisualDefectHintResult> {
  if (!isAllowedRawProduceId(produceId)) {
    throw new Error('Visual defect hints are strictly restricted to the 15 raw produce items.');
  }

  const bitmap = await createImageBitmap(blob);
  try {
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(1, bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Could not initialize 2D canvas for raw produce inspection.');
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const imageData = ctx.getImageData(0, 0, width, height);
    return analyzeRawProducePixels(imageData.data, width, height, produceId);
  } finally {
    bitmap.close();
  }
}
