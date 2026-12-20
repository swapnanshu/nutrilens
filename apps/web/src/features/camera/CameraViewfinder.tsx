import { useCallback, useEffect, useRef, useState } from 'react';
import type { FoodRecord, HouseRecipeRecord, ProfileRecord } from '@nutrilens/shared';
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  FreshnessIcon,
  MicIcon,
  SearchIcon,
  StarIcon,
} from '../../components/Icons.js';
import { db } from '../../db/schema.js';
import {
  preparePlateImageFromBlob,
  preparePlateImageFromVideo,
  type PreparedPlateImage,
} from '../../lib/imagePrep.js';
import { useModalBackHandler } from '../../lib/useHistoryNavigation.js';
import { lookupBarcode } from '../barcode/barcodeLookup.js';
import { getBarcodeDetector, hasNativeBarcodeDetector } from '../barcode/barcodeScanner.js';
import { QuickLabelModal } from '../barcode/QuickLabelModal.js';
import { useSpeechSearch } from '../search/useSpeechSearch.js';
import type { VisionModelState } from '../vision-t2/useVisionModel.js';
import {
  enableContinuousAutofocus,
  selectRearCameras,
  triggerTapToFocus,
} from './cameraFocus.js';

export interface CameraViewfinderProps {
  profile: ProfileRecord;
  topRecipe: HouseRecipeRecord | null;
  vision: VisionModelState;
  isOnline?: boolean;
  hasByokCloud?: boolean;
  hasRelayCloud?: boolean;
  activeLeftoverCount: number;
  onBackHome: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenFreshness: () => void;
  onOpenSearch: (initialQuery?: string) => void;
  onQuickUseRecipe: (recipe: HouseRecipeRecord) => void;
  onBarcodeFoodFound: (food: FoodRecord) => void;
  onPlateCaptured: (image: PreparedPlateImage) => void;
}

type CameraStatus = 'initializing' | 'live' | 'denied' | 'unavailable';

export function CameraViewfinder({
  profile,
  topRecipe,
  vision,
  isOnline = true,
  hasByokCloud = false,
  hasRelayCloud = false,
  activeLeftoverCount,
  onBackHome,
  onOpenProfileSwitcher,
  onOpenFreshness,
  onOpenSearch,
  onQuickUseRecipe,
  onBarcodeFoodFound,
  onPlateCaptured,
}: CameraViewfinderProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const focusTimerRef = useRef<number | null>(null);
  const busyBarcodeRef = useRef(false);
  const lastCodeRef = useRef<string | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [rearDevices, setRearDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [focusReticle, setFocusReticle] = useState<{ x: number; y: number } | null>(null);
  const [scanMessage, setScanMessage] = useState<string>(
    hasNativeBarcodeDetector() ? 'Barcode ready' : 'Barcode ready (WASM)',
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [quickLabelBarcode, setQuickLabelBarcode] = useState<string | null>(null);
  const [shutterHint, setShutterHint] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);

  const speech = useSpeechSearch((transcript) => {
    onOpenSearch(transcript);
  });

  useModalBackHandler(quickLabelBarcode !== null, () => {
    setQuickLabelBarcode(null);
    lastCodeRef.current = null;
  });

  const handleResolvedBarcode = useCallback(
    async (rawCode: string) => {
      if (busyBarcodeRef.current) return;
      busyBarcodeRef.current = true;
      setScanMessage(`Checking ${rawCode}…`);
      try {
        const result = await lookupBarcode(db, rawCode);
        if (result.status === 'invalid') {
          setScanMessage('Enter an 8–14 digit EAN/UPC barcode.');
        } else if (result.status === 'found') {
          onBarcodeFoodFound(result.food);
        } else {
          setScanMessage(
            result.offline
              ? 'Not in local DB (offline) — enter 5-field label.'
              : 'Not found in OFF — enter 5-field label.',
          );
          setQuickLabelBarcode(result.barcode);
        }
      } finally {
        busyBarcodeRef.current = false;
      }
    },
    [onBarcodeFoodFound],
  );

  // Start rear camera stream with high-res + continuous autofocus + main rear lens selection
  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('unavailable');
        return;
      }
      try {
        const videoConstraints: MediaTrackConstraints = activeDeviceId
          ? {
              deviceId: { exact: activeDeviceId },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            };

        stream = await navigator.mediaDevices.getUserMedia({
          video: videoConstraints,
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const track = stream.getVideoTracks()[0] ?? null;
        videoTrackRef.current = track;

        if (track) {
          await enableContinuousAutofocus(track);
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraStatus('live');

        // Enumerate rear lenses once permission is granted; switch away from fixed-focus ultrawide if needed
        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!active) return;
          const selection = selectRearCameras(devices);
          setRearDevices(selection.rearDevices);
          const currentId = track?.getSettings().deviceId ?? null;
          if (!activeDeviceId && selection.preferredDeviceId && currentId && currentId !== selection.preferredDeviceId) {
            setActiveDeviceId(selection.preferredDeviceId);
          } else if (!activeDeviceId && currentId) {
            setActiveDeviceId(currentId);
          }
        }
      } catch (err) {
        if (!active) return;
        const name = err instanceof DOMException ? err.name : '';
        setCameraStatus(name === 'NotAllowedError' ? 'denied' : 'unavailable');
      }
    }

    void startCamera();

    return () => {
      active = false;
      videoTrackRef.current = null;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [activeDeviceId]);

  function handleCycleRearLens() {
    if (rearDevices.length < 2) return;
    const currentIdx = rearDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const nextIdx = (currentIdx + 1) % rearDevices.length;
    const nextDevice = rearDevices[nextIdx];
    if (nextDevice) {
      setActiveDeviceId(nextDevice.deviceId);
    }
  }

  function handleTapToFocus(e: React.PointerEvent<HTMLVideoElement>) {
    if (cameraStatus !== 'live') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const normX = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const normY = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    setFocusReticle({ x: normX, y: normY });
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      setFocusReticle(null);
      focusTimerRef.current = null;
    }, 900);

    const track = videoTrackRef.current;
    if (track) {
      void triggerTapToFocus(track, normX, normY);
    }
  }

  // Continuous barcode detection loop when camera stream is live
  useEffect(() => {
    if (cameraStatus !== 'live' || quickLabelBarcode !== null) return;
    let cancelled = false;

    const timer = window.setInterval(() => {
      void (async () => {
        if (cancelled || busyBarcodeRef.current) return;
        const video = videoRef.current;
        if (!video || video.readyState < 2) return;
        try {
          const detector = await getBarcodeDetector();
          const detected = await detector.detect(video);
          const code = detected[0]?.rawValue?.trim();
          if (code && code !== lastCodeRef.current) {
            lastCodeRef.current = code;
            await handleResolvedBarcode(code);
          }
        } catch {
          // Ignore transient frame decode errors
        }
      })();
    }, 480);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [cameraStatus, quickLabelBarcode, handleResolvedBarcode]);

  async function handleManualLookup() {
    if (!manualCode.trim()) return;
    await handleResolvedBarcode(manualCode.trim());
  }

  async function handleShutterCapture() {
    if (capturing) return;
    setShutterHint(null);

    if (cameraStatus !== 'live' || !videoRef.current || videoRef.current.readyState < 2) {
      photoInputRef.current?.click();
      return;
    }

    setCapturing(true);
    try {
      const prepared = await preparePlateImageFromVideo(videoRef.current);
      onPlateCaptured(prepared);
    } catch (err) {
      setShutterHint(
        err instanceof Error ? err.message : 'Could not capture frame. Try photo upload or Search.',
      );
    } finally {
      setCapturing(false);
    }
  }

  async function handleFileSelected(file: File | undefined) {
    if (!file || capturing) return;
    setShutterHint(null);
    setCapturing(true);
    try {
      const prepared = await preparePlateImageFromBlob(file);
      onPlateCaptured(prepared);
    } catch (err) {
      setShutterHint(
        err instanceof Error ? err.message : 'Could not decode image. Try another photo.',
      );
    } finally {
      setCapturing(false);
    }
  }

  const localFallbackLabel = vision.capabilities?.lowRam
    ? 'Tier 1 Search (<4 GB)'
    : vision.downloading
      ? `SigLIP ${vision.progressPct}%`
      : vision.downloaded
        ? `SigLIP (${vision.activeBackend === 'webgpu' ? 'WebGPU' : 'WASM'})`
        : 'SigLIP not downloaded';

  const visionBadge =
    isOnline && hasByokCloud
      ? 'Online · BYOK Gemini (SigLIP offline fallback)'
      : isOnline && hasRelayCloud
        ? 'Online · Cloud AI (SigLIP offline fallback)'
        : !isOnline
          ? `Offline · ${localFallbackLabel}`
          : `Local · ${localFallbackLabel} (Add Cloud AI in Settings)`;

  return (
    <main className="camera-shell">
      <div className="camera-stage">
        {cameraStatus === 'live' || cameraStatus === 'initializing' ? (
          <video
            ref={videoRef}
            className="camera-video"
            playsInline
            muted
            autoPlay
            aria-label="Live camera viewfinder — tap to focus"
            onPointerDown={handleTapToFocus}
          />
        ) : (
          <div className="camera-fallback">
            <div className="nl-card stack-md">
              <span className="nl-pill nl-pill-saffron">
                {cameraStatus === 'denied' ? 'Camera Permission Denied' : 'Camera Unavailable'}
              </span>
              <h1 className="nl-heading">Scan by Barcode or Alias Search</h1>
              <p className="nl-muted">
                Enter an EAN/UPC barcode below or search regional Indian dishes offline in under
                200 ms.
              </p>

              <div className="barcode-input-row">
                <input
                  type="text"
                  inputMode="numeric"
                  className="nl-input tnum"
                  placeholder="Enter EAN-13 / UPC barcode…"
                  aria-label="Manual barcode number"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                />
                <button
                  type="button"
                  className="nl-btn-primary"
                  onClick={() => void handleManualLookup()}
                >
                  Lookup
                </button>
              </div>

              <button
                type="button"
                className="nl-btn-glass"
                onClick={() => photoInputRef.current?.click()}
              >
                Upload Plate Photo (EXIF stripped)
              </button>
            </div>
          </div>
        )}

        <div className="camera-brackets" aria-hidden="true" />

        {focusReticle ? (
          <svg
            className="camera-focus-overlay"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <circle
              className="camera-focus-ring"
              cx={Math.round(focusReticle.x * 1000) / 10}
              cy={Math.round(focusReticle.y * 1000) / 10}
              r="5"
            />
          </svg>
        ) : null}

        {/* Top Frosted-Glass HUD */}
        <header className="camera-top-hud">
          <button
            type="button"
            className="nl-icon-btn hud-btn"
            aria-label="Back to Today Home"
            onClick={onBackHome}
          >
            <ArrowLeftIcon />
          </button>

          <button
            type="button"
            className="profile-pill hud-pill"
            aria-label="Switch active profile"
            onClick={onOpenProfileSwitcher}
          >
            <span className="status-dot" aria-hidden="true" />
            <span>{profile.name}</span>
            <ChevronDownIcon />
            <span className="local-tag">Local</span>
          </button>

          <button
            type="button"
            className="nl-icon-btn hud-btn hud-badge-wrap"
            aria-label={
              activeLeftoverCount > 0
                ? `Freshness timers (${activeLeftoverCount} active)`
                : 'Freshness timers'
            }
            onClick={onOpenFreshness}
          >
            <FreshnessIcon />
            {activeLeftoverCount > 0 ? (
              <span className="hud-badge tnum" aria-hidden="true">
                {activeLeftoverCount}
              </span>
            ) : null}
          </button>
        </header>

        {/* Bottom Thumb-Zone Dock (NO bottom nav bar) */}
        <section className="camera-bottom-hud stack-sm">
          <div className="camera-status-row">
            <span className="nl-pill hud-pill" aria-live="polite">
              <span className="status-dot" aria-hidden="true" />
              <span>{scanMessage}</span>
            </span>
            <div className="row-compact">
              {rearDevices.length > 1 ? (
                <button
                  type="button"
                  className="nl-pill hud-pill touch-target tnum"
                  aria-label="Switch rear camera lens"
                  onClick={handleCycleRearLens}
                >
                  Lens {Math.max(1, rearDevices.findIndex((d) => d.deviceId === activeDeviceId) + 1)}/
                  {rearDevices.length}
                </button>
              ) : null}
              <button
                type="button"
                className="nl-pill hud-pill touch-target"
                onClick={() => setManualOpen((v) => !v)}
              >
                {manualOpen ? 'Hide Barcode' : 'Type Barcode'}
              </button>
            </div>
          </div>

          {manualOpen && cameraStatus === 'live' ? (
            <div className="barcode-input-row">
              <input
                type="text"
                inputMode="numeric"
                className="nl-input tnum"
                placeholder="Enter EAN-13 / UPC barcode…"
                aria-label="Manual barcode number"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
              />
              <button
                type="button"
                className="nl-btn-primary"
                onClick={() => void handleManualLookup()}
              >
                Lookup
              </button>
            </div>
          ) : null}

          {shutterHint ? (
            <p className="nl-pill nl-pill-saffron" aria-live="polite">
              {shutterHint}
            </p>
          ) : null}

          <div className="shutter-row">
            {topRecipe ? (
              <button
                type="button"
                className="recipe-chip hud-pill"
                onClick={() => onQuickUseRecipe(topRecipe)}
              >
                <StarIcon className="inline-star" />
                <span>{topRecipe.name}</span>
              </button>
            ) : (
              <span className="icon-spacer" aria-hidden="true" />
            )}

            <button
              type="button"
              className="camera-shutter-btn"
              aria-label="Capture plate photo"
              disabled={capturing}
              onClick={() => void handleShutterCapture()}
            >
              <span className="camera-shutter-inner" />
            </button>

            <button
              type="button"
              className="nl-pill hud-pill touch-target"
              aria-label="Choose plate photo from gallery"
              onClick={() => photoInputRef.current?.click()}
            >
              Gallery
            </button>
          </div>

          <p className="field-note text-center tnum" aria-live="polite">
            {visionBadge}
          </p>

          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            className="sr-only"
            aria-label="Select plate photo"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void handleFileSelected(file);
            }}
          />

          <div className="camera-search-row">
            <button
              type="button"
              className="camera-search-btn"
              onClick={() => onOpenSearch()}
            >
              <SearchIcon />
              <span>Search poli, amti, saadam…</span>
            </button>
            {speech.available ? (
              <button
                type="button"
                className={speech.listening ? 'nl-icon-btn mic-listening' : 'nl-icon-btn hud-btn'}
                aria-label={speech.listening ? 'Stop voice search' : 'Voice search'}
                onClick={() => (speech.listening ? speech.stop() : speech.start())}
              >
                <MicIcon />
              </button>
            ) : null}
          </div>
        </section>
      </div>

      {quickLabelBarcode !== null ? (
        <QuickLabelModal
          barcode={quickLabelBarcode}
          onSaved={(food) => {
            setQuickLabelBarcode(null);
            onBarcodeFoodFound(food);
          }}
          onClose={() => {
            setQuickLabelBarcode(null);
            lastCodeRef.current = null;
          }}
        />
      ) : null}
    </main>
  );
}
