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
import { lookupBarcode } from '../barcode/barcodeLookup.js';
import { getBarcodeDetector, hasNativeBarcodeDetector } from '../barcode/barcodeScanner.js';
import { QuickLabelModal } from '../barcode/QuickLabelModal.js';
import { useSpeechSearch } from '../search/useSpeechSearch.js';

export interface CameraViewfinderProps {
  profile: ProfileRecord;
  topRecipe: HouseRecipeRecord | null;
  onBackHome: () => void;
  onOpenProfileSwitcher: () => void;
  onOpenFreshnessNotice: () => void;
  onOpenSearch: (initialQuery?: string) => void;
  onQuickUseRecipe: (recipe: HouseRecipeRecord) => void;
  onBarcodeFoodFound: (food: FoodRecord) => void;
}

type CameraStatus = 'initializing' | 'live' | 'denied' | 'unavailable';

export function CameraViewfinder({
  profile,
  topRecipe,
  onBackHome,
  onOpenProfileSwitcher,
  onOpenFreshnessNotice,
  onOpenSearch,
  onQuickUseRecipe,
  onBarcodeFoodFound,
}: CameraViewfinderProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const busyBarcodeRef = useRef(false);
  const lastCodeRef = useRef<string | null>(null);

  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('initializing');
  const [scanMessage, setScanMessage] = useState<string>(
    hasNativeBarcodeDetector() ? 'Barcode ready' : 'Barcode ready (WASM)',
  );
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [quickLabelBarcode, setQuickLabelBarcode] = useState<string | null>(null);
  const [shutterHint, setShutterHint] = useState<string | null>(null);

  const speech = useSpeechSearch((transcript) => {
    onOpenSearch(transcript);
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

  // Start rear camera stream
  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;

    async function startCamera() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('unavailable');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setCameraStatus('live');
      } catch (err) {
        if (!active) return;
        const name = err instanceof DOMException ? err.name : '';
        setCameraStatus(name === 'NotAllowedError' ? 'denied' : 'unavailable');
      }
    }

    void startCamera();

    return () => {
      active = false;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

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
            aria-label="Live camera viewfinder"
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
            </div>
          </div>
        )}

        <div className="camera-brackets" aria-hidden="true" />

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
            className="nl-icon-btn hud-btn"
            aria-label="Freshness timers"
            onClick={onOpenFreshnessNotice}
          >
            <FreshnessIcon />
          </button>
        </header>

        {/* Bottom Thumb-Zone Dock (NO bottom nav bar) */}
        <section className="camera-bottom-hud stack-sm">
          <div className="camera-status-row">
            <span className="nl-pill hud-pill" aria-live="polite">
              <span className="status-dot" aria-hidden="true" />
              <span>{scanMessage}</span>
            </span>
            <button
              type="button"
              className="nl-pill hud-pill touch-target"
              onClick={() => setManualOpen((v) => !v)}
            >
              {manualOpen ? 'Hide Barcode' : 'Type Barcode'}
            </button>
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
              onClick={() =>
                setShutterHint(
                  'On-device SigLIP & cloud thali photo recognition arrive in M2/M3. Point at a barcode or tap Search below.',
                )
              }
            >
              <span className="camera-shutter-inner" />
            </button>

            <span className="icon-spacer" aria-hidden="true" />
          </div>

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
