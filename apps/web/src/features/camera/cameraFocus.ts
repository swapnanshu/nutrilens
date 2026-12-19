/**
 * Typed helpers for Android/iOS rear camera lens selection, continuous autofocus,
 * and tap-to-focus via MediaTrackCapabilities / applyConstraints (zero `any`).
 */

export interface ExtendedMediaTrackCapabilities extends MediaTrackCapabilities {
  focusMode?: string[];
  exposureMode?: string[];
  whiteBalanceMode?: string[];
  pointsOfInterest?: boolean;
}

export interface ExtendedMediaTrackConstraintSet extends MediaTrackConstraintSet {
  focusMode?: string;
  exposureMode?: string;
  whiteBalanceMode?: string;
  pointsOfInterest?: Array<{ x: number; y: number }>;
}

export interface RearCameraSelection {
  rearDevices: MediaDeviceInfo[];
  preferredDeviceId: string | null;
}

function scoreRearCameraLabel(label: string, index: number): number {
  const lower = label.toLowerCase();
  let score = 0;

  // Strongly prefer Android Chrome's primary back sensor ("camera2 0, facing back")
  if (/\bcamera2\s+0\b/.test(lower) || /\bback\s+camera\s+0\b/.test(lower)) {
    score += 50;
  }
  if (/main|primary|standard/.test(lower)) {
    score += 30;
  }
  // Penalize fixed-focus ultrawide, macro, telephoto, depth/ToF lenses
  if (/ultra|0\.5|0\.6|macro|tele|zoom|depth|tof|\bir\b/.test(lower)) {
    score -= 40;
  }
  // Slight preference for earlier index among equal rear lenses
  score -= index * 2;
  return score;
}

export function selectRearCameras(devices: readonly MediaDeviceInfo[]): RearCameraSelection {
  const videoInputs = devices.filter((d) => d.kind === 'videoinput');
  const rearDevices = videoInputs.filter((d) => {
    const label = d.label.toLowerCase();
    if (/front|user|selfie/.test(label)) return false;
    return /back|rear|environment/.test(label) || videoInputs.length === 1;
  });

  if (rearDevices.length === 0) {
    return { rearDevices: [], preferredDeviceId: null };
  }

  const ranked = rearDevices
    .map((device, index) => ({ device, score: scoreRearCameraLabel(device.label, index) }))
    .sort((a, b) => b.score - a.score);

  return {
    rearDevices,
    preferredDeviceId: ranked[0]?.device.deviceId ?? null,
  };
}

function getExtendedCapabilities(track: MediaStreamTrack): ExtendedMediaTrackCapabilities | null {
  if (typeof track.getCapabilities !== 'function') return null;
  try {
    return track.getCapabilities() as ExtendedMediaTrackCapabilities;
  } catch {
    return null;
  }
}

/**
 * Enables continuous autofocus (and auto-exposure/WB where supported) on the active rear video track.
 */
export async function enableContinuousAutofocus(track: MediaStreamTrack): Promise<boolean> {
  const caps = getExtendedCapabilities(track);
  if (!caps) return false;

  const advancedConstraint: ExtendedMediaTrackConstraintSet = {};
  let hasAny = false;

  if (Array.isArray(caps.focusMode) && caps.focusMode.includes('continuous')) {
    advancedConstraint.focusMode = 'continuous';
    hasAny = true;
  }
  if (Array.isArray(caps.exposureMode) && caps.exposureMode.includes('continuous')) {
    advancedConstraint.exposureMode = 'continuous';
    hasAny = true;
  }
  if (Array.isArray(caps.whiteBalanceMode) && caps.whiteBalanceMode.includes('continuous')) {
    advancedConstraint.whiteBalanceMode = 'continuous';
    hasAny = true;
  }

  if (!hasAny) return false;

  try {
    await track.applyConstraints({
      advanced: [advancedConstraint as MediaTrackConstraintSet],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Triggers a tap-to-focus cycle at normalized coordinates (0..1, 0..1), then restores
 * continuous autofocus after 1.5 s so the stream stays locked and sharp.
 */
export async function triggerTapToFocus(
  track: MediaStreamTrack,
  normX: number,
  normY: number,
): Promise<boolean> {
  const caps = getExtendedCapabilities(track);
  if (!caps) return false;

  const x = Math.min(1, Math.max(0, normX));
  const y = Math.min(1, Math.max(0, normY));
  const modes = Array.isArray(caps.focusMode) ? caps.focusMode : [];

  const focusConstraint: ExtendedMediaTrackConstraintSet = {};
  if (modes.includes('single-shot')) {
    focusConstraint.focusMode = 'single-shot';
  } else if (modes.includes('continuous')) {
    focusConstraint.focusMode = 'continuous';
  } else {
    return false;
  }

  if (caps.pointsOfInterest) {
    focusConstraint.pointsOfInterest = [{ x, y }];
  }

  try {
    await track.applyConstraints({
      advanced: [focusConstraint as MediaTrackConstraintSet],
    });
    if (modes.includes('continuous') && focusConstraint.focusMode === 'single-shot') {
      window.setTimeout(() => {
        if (track.readyState === 'live') {
          void enableContinuousAutofocus(track);
        }
      }, 1500);
    }
    return true;
  } catch {
    return false;
  }
}
