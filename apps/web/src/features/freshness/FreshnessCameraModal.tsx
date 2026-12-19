import { useEffect, useRef, useState } from 'react';
import { ArrowLeftIcon, ShieldIcon } from '../../components/Icons.js';
import {
  enableContinuousAutofocus,
  selectRearCameras,
  triggerTapToFocus,
} from '../camera/cameraFocus.js';
import { useEscapeKey } from '../../lib/useEscapeKey.js';

export interface FreshnessCameraModalProps {
  mode: 'package_date_ocr' | 'raw_produce_hint';
  title: string;
  badgeText: string;
  caveat: string;
  onCapturedBlob: (blob: Blob) => void;
  onClose: () => void;
}

type ModalCameraStatus = 'initializing' | 'live' | 'denied' | 'unavailable';

function captureVideoFrameAsJpegBlob(video: HTMLVideoElement): Promise<Blob> {
  const width = video.videoWidth || 640;
  const height = video.videoHeight || 480;
  const maxDim = 1024;
  const scale = Math.min(1, maxDim / Math.max(1, width, height));
  const outW = Math.max(1, Math.round(width * scale));
  const outH = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return Promise.reject(new Error('Could not initialize camera capture canvas.'));
  }
  ctx.drawImage(video, 0, 0, outW, outH);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Could not capture frame from camera.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      0.9,
    );
  });
}

/**
 * Ephemeral live rear-camera capture sheet strictly for:
 * - Packaged food FSSAI date OCR (`package_date_ocr`)
 * - Experimental visual defect hint on the 15 allowed raw produce items (`raw_produce_hint`)
 * Never used for cooked meals, gravies, dairy, meat, or fish.
 */
export function FreshnessCameraModal({
  mode,
  title,
  badgeText,
  caveat,
  onCapturedBlob,
  onClose,
}: FreshnessCameraModalProps) {
  useEscapeKey(true, onClose);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const focusTimerRef = useRef<number | null>(null);

  const [status, setStatus] = useState<ModalCameraStatus>('initializing');
  const [rearDevices, setRearDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [focusReticle, setFocusReticle] = useState<{ x: number; y: number } | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let stream: MediaStream | null = null;

    async function startStream() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStatus('unavailable');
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
        setStatus('live');

        if (navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          if (!active) return;
          const selection = selectRearCameras(devices);
          setRearDevices(selection.rearDevices);
          const currentId = track?.getSettings().deviceId ?? null;
          if (
            !activeDeviceId &&
            selection.preferredDeviceId &&
            currentId &&
            currentId !== selection.preferredDeviceId
          ) {
            setActiveDeviceId(selection.preferredDeviceId);
          } else if (!activeDeviceId && currentId) {
            setActiveDeviceId(currentId);
          }
        }
      } catch (err) {
        if (!active) return;
        const name = err instanceof DOMException ? err.name : '';
        setStatus(name === 'NotAllowedError' ? 'denied' : 'unavailable');
      }
    }

    void startStream();

    return () => {
      active = false;
      videoTrackRef.current = null;
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
      }
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [activeDeviceId]);

  function handleCycleLens() {
    if (rearDevices.length < 2) return;
    const idx = rearDevices.findIndex((d) => d.deviceId === activeDeviceId);
    const next = rearDevices[(idx + 1) % rearDevices.length];
    if (next) setActiveDeviceId(next.deviceId);
  }

  function handleTapFocus(e: React.PointerEvent<HTMLVideoElement>) {
    if (status !== 'live') return;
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
    if (videoTrackRef.current) {
      void triggerTapToFocus(videoTrackRef.current, normX, normY);
    }
  }

  async function handleShutter() {
    if (capturing) return;
    setErrorMsg(null);
    if (status !== 'live' || !videoRef.current || videoRef.current.readyState < 2) {
      fileInputRef.current?.click();
      return;
    }
    setCapturing(true);
    try {
      const blob = await captureVideoFrameAsJpegBlob(videoRef.current);
      onCapturedBlob(blob);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not capture frame.');
    } finally {
      setCapturing(false);
    }
  }

  return (
    <div
      className="freshness-camera-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="camera-shell">
        <div className="camera-stage">
          {status === 'live' || status === 'initializing' ? (
            <video
              ref={videoRef}
              className="camera-video"
              playsInline
              muted
              autoPlay
              aria-label={`${title} live camera — tap to focus`}
              onPointerDown={handleTapFocus}
            />
          ) : (
            <div className="camera-fallback">
              <div className="nl-card stack-md">
                <span className="nl-pill nl-pill-saffron">
                  {status === 'denied' ? 'Camera Permission Denied' : 'Camera Unavailable'}
                </span>
                <h2 className="nl-heading">{title}</h2>
                <p className="field-note">
                  Live camera is unavailable here. Choose a photo from your gallery as a fallback.
                </p>
                <button
                  type="button"
                  className="nl-btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload from Gallery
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

          <header className="camera-top-hud">
            <button
              type="button"
              className="nl-icon-btn hud-btn"
              aria-label="Close live camera"
              onClick={onClose}
            >
              <ArrowLeftIcon />
            </button>

            <span className="nl-pill hud-pill">{title}</span>

            <span className="nl-pill nl-pill-saffron">{badgeText}</span>
          </header>

          <section className="camera-bottom-hud stack-sm">
            <div className="nl-card freshness-caveat-card stack-xs">
              <p className="freshness-caveat-text">
                <ShieldIcon />
                <span>{caveat}</span>
              </p>
            </div>

            {errorMsg ? (
              <p className="nl-pill nl-pill-coral" role="alert">
                {errorMsg}
              </p>
            ) : null}

            <div className="shutter-row">
              {rearDevices.length > 1 ? (
                <button
                  type="button"
                  className="nl-pill hud-pill touch-target tnum"
                  aria-label="Switch rear camera lens"
                  onClick={handleCycleLens}
                >
                  Lens {Math.max(1, rearDevices.findIndex((d) => d.deviceId === activeDeviceId) + 1)}/
                  {rearDevices.length}
                </button>
              ) : (
                <span className="icon-spacer" aria-hidden="true" />
              )}

              <button
                type="button"
                className="camera-shutter-btn"
                aria-label={
                  mode === 'package_date_ocr'
                    ? 'Capture package date photo'
                    : 'Capture raw produce photo'
                }
                disabled={capturing}
                onClick={() => void handleShutter()}
              >
                <span className="camera-shutter-inner" />
              </button>

              <button
                type="button"
                className="nl-pill hud-pill touch-target"
                aria-label="Upload photo from gallery"
                onClick={() => fileInputRef.current?.click()}
              >
                Gallery
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label={`Upload gallery photo for ${title}`}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) onCapturedBlob(file);
              }}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
