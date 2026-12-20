/**
 * Lazy-loaded Tier 2 on-device SigLIP vision encoder via @huggingface/transformers.
 * NEVER statically imported from critical-path files — loaded only via dynamic import()
 * inside visionService.ts after user confirms Wi-Fi download on >=4 GB RAM devices.
 */

import {
  AutoProcessor,
  RawImage,
  SiglipVisionModel,
  env,
  type PreTrainedModel,
  type Processor,
} from '@huggingface/transformers';
import type { VisionBackend } from './deviceCapabilities.js';
import { l2Normalize } from './siglipRanking.js';
import { logDiagnostic } from '../../lib/diagnostics.js';

export const SIGLIP_MODEL_ID = 'Xenova/siglip-base-patch16-224';

export interface SiglipDownloadProgress {
  status: string;
  file?: string;
  progress: number; // 0..100
  loaded?: number;
  total?: number;
}

export interface SiglipEmbeddingResult {
  embedding: Float32Array;
  backend: VisionBackend;
  durationMs: number;
}

interface LoadedEngine {
  processor: Processor;
  model: PreTrainedModel;
  backend: VisionBackend;
}

let loadedEngine: LoadedEngine | null = null;
let loadingPromise: Promise<LoadedEngine> | null = null;

function supportsWebAssemblyJspi(): boolean {
  return (
    typeof WebAssembly !== 'undefined' &&
    typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function'
  );
}

function configureTransformersEnv(useJspiWebGpu: boolean): void {
  env.allowLocalModels = false;
  env.useBrowserCache = true;
  // Disable Transformers.js blob: URL wrapping for WASM factory so strict CSP
  // (`script-src 'self' 'wasm-unsafe-eval'`) never blocks self-hosted /wasm/ort/*.mjs.
  // Workbox already caches /wasm/ort/*.{wasm,mjs} with CacheFirst.
  if ('useWasmCache' in env) {
    (env as { useWasmCache: boolean }).useWasmCache = false;
  }

  // Point ONNX Runtime Web strictly to exact self-hosted /wasm/ort/ files (zero CDN, zero 404).
  // - JSPI build (16.8 MB) exports `webgpuInit` and supports both WebGPU + WASM.
  // - Standard build (14.26 MB) supports CPU SIMD WASM on browsers without JSPI (e.g. older Safari).
  const onnxBackend = env.backends.onnx;
  if (onnxBackend?.wasm) {
    const suffix = useJspiWebGpu ? '.jspi' : '';
    onnxBackend.wasm.wasmPaths = {
      mjs: `/wasm/ort/ort-wasm-simd-threaded${suffix}.mjs`,
      wasm: `/wasm/ort/ort-wasm-simd-threaded${suffix}.wasm`,
    };
    // Single-threaded WASM avoids requiring Cross-Origin-Isolation (COOP/COEP) headers.
    onnxBackend.wasm.numThreads = 1;
  }
}

async function initModelWithBackend(
  backend: VisionBackend,
  useJspiWebGpu: boolean,
  onProgress?: (p: SiglipDownloadProgress) => void,
): Promise<LoadedEngine> {
  configureTransformersEnv(useJspiWebGpu);

  let lastFile = '';
  const progressCallback = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    if (info.file) lastFile = info.file;
    if (!onProgress) return;
    onProgress({
      status: info.status ?? 'downloading',
      file: info.file,
      progress: typeof info.progress === 'number' ? Math.round(info.progress) : 0,
      loaded: info.loaded,
      total: info.total,
    });
  };

  logDiagnostic('info', 'siglip', `Loading AutoProcessor (${SIGLIP_MODEL_ID}, backend=${backend})`);
  let processor: Processor;
  try {
    processor = await AutoProcessor.from_pretrained(SIGLIP_MODEL_ID, {
      progress_callback: progressCallback,
    });
  } catch (err) {
    const msg = `AutoProcessor fetch failed${lastFile ? ` (${lastFile})` : ''}: ${err instanceof Error ? err.message : String(err)}`;
    logDiagnostic('error', 'siglip', msg, err);
    throw new Error(msg, { cause: err });
  }

  logDiagnostic('info', 'siglip', `Loading SiglipVisionModel q8 (${backend})`);
  let model: PreTrainedModel;
  try {
    model = await SiglipVisionModel.from_pretrained(SIGLIP_MODEL_ID, {
      dtype: 'q8',
      device: backend,
      progress_callback: progressCallback,
    });
  } catch (err) {
    const msg = `SiglipVisionModel (${backend}) failed${lastFile ? ` on ${lastFile}` : ''}: ${err instanceof Error ? err.message : String(err)}`;
    logDiagnostic('error', 'siglip', msg, err);
    throw new Error(msg, { cause: err });
  }

  logDiagnostic('info', 'siglip', `SigLIP vision model ready on ${backend}`);
  return { processor, model, backend };
}

/**
 * Loads (and caches in Cache Storage) the quantized SigLIP vision encoder.
 * Attempts WebGPU when preferred and automatically falls back to self-hosted WASM on error.
 */
export async function loadSiglipVisionModel(
  preferredBackend: VisionBackend,
  onProgress?: (p: SiglipDownloadProgress) => void,
): Promise<{ backend: VisionBackend }> {
  if (loadedEngine) {
    return { backend: loadedEngine.backend };
  }
  if (loadingPromise) {
    const engine = await loadingPromise;
    return { backend: engine.backend };
  }

  loadingPromise = (async () => {
    try {
      const canUseJspiWebGpu = preferredBackend === 'webgpu' && supportsWebAssemblyJspi();
      if (canUseJspiWebGpu) {
        try {
          const engine = await initModelWithBackend('webgpu', true, onProgress);
          loadedEngine = engine;
          return engine;
        } catch (webgpuErr) {
          logDiagnostic('warn', 'siglip', 'WebGPU init failed; falling back to self-hosted WASM', webgpuErr);
          // Graceful fallback to WASM using the already-configured JSPI WASM runtime
          const engine = await initModelWithBackend('wasm', true, onProgress);
          loadedEngine = engine;
          return engine;
        }
      }
      // Without JSPI, skip WebGPU completely and initialize CPU SIMD WASM directly
      // so onnxruntime-web never invokes `webgpuInit` on the CPU-only WASM binary.
      const engine = await initModelWithBackend('wasm', false, onProgress);
      loadedEngine = engine;
      return engine;
    } finally {
      loadingPromise = null;
    }
  })();

  const engine = await loadingPromise;
  return { backend: engine.backend };
}

/**
 * Runs a single forward pass of the quantized SigLIP vision encoder on an RGBA buffer
 * and returns a 768-dim L2-normalized Float32Array embedding.
 */
export async function embedPlateImageRgba(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  preferredBackend: VisionBackend,
): Promise<SiglipEmbeddingResult> {
  const start = performance.now();
  await loadSiglipVisionModel(preferredBackend);
  const engine = loadedEngine;
  if (!engine) {
    throw new Error('SigLIP vision engine failed to initialize');
  }

  const rawImage = new RawImage(rgba, width, height, 4);
  const inputs = (await engine.processor(rawImage)) as Record<string, unknown>;
  const outputs = (await engine.model(inputs)) as {
    pooler_output?: { data: Float32Array | ArrayLike<number> };
    last_hidden_state?: { data: Float32Array | ArrayLike<number> };
  };

  const tensorData = outputs.pooler_output?.data;
  if (!tensorData || tensorData.length === 0) {
    throw new Error('SigLIP vision model returned empty pooler_output');
  }

  const rawVec =
    tensorData instanceof Float32Array ? tensorData : Float32Array.from(tensorData);
  const embedding = l2Normalize(rawVec);
  const durationMs = Math.round(performance.now() - start);

  return {
    embedding,
    backend: engine.backend,
    durationMs,
  };
}

export function isSiglipLoadedInMemory(): boolean {
  return loadedEngine !== null;
}

export async function unloadSiglipVisionModel(): Promise<void> {
  if (!loadedEngine) return;
  const toDispose = loadedEngine;
  loadedEngine = null;
  if (typeof toDispose.model.dispose === 'function') {
    await toDispose.model.dispose();
  }
}
