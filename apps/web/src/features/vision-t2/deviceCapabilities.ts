/**
 * Device capability & RAM detection for Tier 2 on-device SigLIP vision.
 * - <4 GB RAM devices skip SigLIP auto-download and degrade cleanly without OOM crashes.
 * - Feature-detects navigator.gpu + adapter/device smoke test; falls back to WASM cleanly.
 */

export type VisionBackend = 'webgpu' | 'wasm';

export interface VisionDeviceCapabilities {
  /** False on <4 GB RAM devices to prevent browser OOM crashes. */
  eligibleForSiglip: boolean;
  lowRam: boolean;
  deviceMemoryGb: number | null;
  webgpuAvailable: boolean;
  preferredBackend: VisionBackend;
  isMeteredOrSaveData: boolean;
  reason?: string;
}

interface NavigatorWithExtras extends Navigator {
  deviceMemory?: number;
  gpu?: {
    requestAdapter: () => Promise<{
      requestDevice: () => Promise<{ destroy?: () => void } | null>;
    } | null>;
  };
  connection?: {
    saveData?: boolean;
    type?: string;
    effectiveType?: string;
  };
}

export const MIN_SIGLIP_RAM_GB = 4;

export async function probeWebGpuSupport(nav?: NavigatorWithExtras): Promise<boolean> {
  const target = nav ?? (typeof navigator !== 'undefined' ? (navigator as NavigatorWithExtras) : undefined);
  if (!target?.gpu || typeof target.gpu.requestAdapter !== 'function') {
    return false;
  }
  try {
    const adapter = await target.gpu.requestAdapter();
    if (!adapter || typeof adapter.requestDevice !== 'function') {
      return false;
    }
    const device = await adapter.requestDevice();
    if (!device) return false;
    device.destroy?.();
    return true;
  } catch {
    return false;
  }
}

export async function detectVisionCapabilities(
  nav?: NavigatorWithExtras,
): Promise<VisionDeviceCapabilities> {
  const target = nav ?? (typeof navigator !== 'undefined' ? (navigator as NavigatorWithExtras) : undefined);

  const rawMem = target?.deviceMemory;
  const deviceMemoryGb = typeof rawMem === 'number' && Number.isFinite(rawMem) ? rawMem : null;
  const lowRam = deviceMemoryGb !== null && deviceMemoryGb < MIN_SIGLIP_RAM_GB;

  const conn = target?.connection;
  const isMeteredOrSaveData = Boolean(
    conn?.saveData || conn?.type === 'cellular' || conn?.effectiveType === '2g' || conn?.effectiveType === '3g',
  );

  if (lowRam) {
    return {
      eligibleForSiglip: false,
      lowRam: true,
      deviceMemoryGb,
      webgpuAvailable: false,
      preferredBackend: 'wasm',
      isMeteredOrSaveData,
      reason: `Device reports ${deviceMemoryGb} GB RAM (<${MIN_SIGLIP_RAM_GB} GB). On-device SigLIP is disabled to prevent OOM; use fast offline alias search & barcodes.`,
    };
  }

  const webgpuAvailable = await probeWebGpuSupport(target);
  return {
    eligibleForSiglip: true,
    lowRam: false,
    deviceMemoryGb,
    webgpuAvailable,
    preferredBackend: webgpuAvailable ? 'webgpu' : 'wasm',
    isMeteredOrSaveData,
  };
}
