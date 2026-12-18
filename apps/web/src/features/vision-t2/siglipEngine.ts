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

function configureTransformersEnv(): void {
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  // Point ONNX Runtime Web strictly to self-hosted /wasm/ort/ (zero third-party CDN, strict CSP).
  const onnxBackend = env.backends.onnx;
  if (onnxBackend?.wasm) {
    onnxBackend.wasm.wasmPaths = '/wasm/ort/';
    // Single-threaded WASM avoids requiring Cross-Origin-Isolation (COOP/COEP) headers.
    onnxBackend.wasm.numThreads = 1;
  }
}

async function initModelWithBackend(
  backend: VisionBackend,
  onProgress?: (p: SiglipDownloadProgress) => void,
): Promise<LoadedEngine> {
  configureTransformersEnv();

  const progressCallback = (info: {
    status?: string;
    file?: string;
    progress?: number;
    loaded?: number;
    total?: number;
  }) => {
    if (!onProgress) return;
    onProgress({
      status: info.status ?? 'downloading',
      file: info.file,
      progress: typeof info.progress === 'number' ? Math.round(info.progress) : 0,
      loaded: info.loaded,
      total: info.total,
    });
  };

  const processor = await AutoProcessor.from_pretrained(SIGLIP_MODEL_ID, {
    progress_callback: progressCallback,
  });

  const model = await SiglipVisionModel.from_pretrained(SIGLIP_MODEL_ID, {
    dtype: 'q8',
    device: backend,
    progress_callback: progressCallback,
  });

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
      if (preferredBackend === 'webgpu') {
        try {
          const engine = await initModelWithBackend('webgpu', onProgress);
          loadedEngine = engine;
          return engine;
        } catch {
          // Graceful fallback to self-hosted WASM if WebGPU adapter/shader/JSEP fails
        }
      }
      const engine = await initModelWithBackend('wasm', onProgress);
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
