export interface DetectedBarcodeLike {
  rawValue: string;
  format?: string;
}

export interface BarcodeDetectorLike {
  detect(source: ImageBitmapSource): Promise<DetectedBarcodeLike[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

const SUPPORTED_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

let cachedDetectorPromise: Promise<BarcodeDetectorLike> | null = null;

/**
 * Returns a BarcodeDetector instance using native hardware acceleration (Android Chrome)
 * when available, or lazy-loading self-hosted zxing-wasm (/wasm/zxing_reader.wasm) on iOS/Firefox.
 */
export async function getBarcodeDetector(): Promise<BarcodeDetectorLike> {
  if (cachedDetectorPromise) return cachedDetectorPromise;

  cachedDetectorPromise = (async () => {
    const win = typeof window !== 'undefined'
      ? (window as Window & { BarcodeDetector?: NativeBarcodeDetectorCtor })
      : undefined;

    if (win?.BarcodeDetector) {
      return new win.BarcodeDetector({ formats: [...SUPPORTED_FORMATS] });
    }

    const ponyfill = await import('barcode-detector/ponyfill');
    ponyfill.setZXingModuleOverrides({
      locateFile: (path: string) => (path.endsWith('.wasm') ? '/wasm/zxing_reader.wasm' : path),
    });
    return new ponyfill.BarcodeDetector({ formats: [...SUPPORTED_FORMATS] });
  })();

  return cachedDetectorPromise;
}

export function hasNativeBarcodeDetector(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window;
}
