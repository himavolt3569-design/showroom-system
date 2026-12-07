"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Crosshair,
  Flashlight,
  ImageUp,
  Keyboard,
  Loader2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { extractBarcodeString } from "@/lib/offline/syncEngine";
import { cn } from "@/lib/utils";

interface DetectedCamera {
  id: string;
  label: string;
}

interface CameraBarcodeScannerProps {
  onScan: (barcodeString: string, rawPayload: string) => void;
  cooldownMs?: number;
  autoStart?: boolean;
  title?: string;
  placeholder?: string;
  actionLabel?: string;
  defaultAutoFocus?: boolean;
  className?: string;
}

function pickPreferredCamera(cameras: DetectedCamera[]): DetectedCamera | null {
  if (cameras.length === 0) return null;
  const rear = cameras.find((cam) =>
    /back|rear|environment|world|wide/i.test(cam.label)
  );
  return rear ?? cameras[0];
}

export function CameraBarcodeScanner({
  onScan,
  cooldownMs = 1500,
  autoStart = false,
  title = "Camera & 1D Laser Barcode Scanner",
  placeholder = "Scan SRA-..., product barcode, SKU, or QR JSON and press Enter",
  actionLabel = "Scan",
  defaultAutoFocus = false,
  className,
}: CameraBarcodeScannerProps) {
  const reactId = useId().replace(/:/g, "");
  const containerId = `sra-scanner-${reactId}`;
  const fileContainerId = `sra-scanner-file-${reactId}`;

  const scannerRef = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const manualInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isMountedRef = useRef(true);
  const lastScanRef = useRef<{ code: string; at: number }>({
    code: "",
    at: 0,
  });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [imageScanning, setImageScanning] = useState(false);
  const [cameras, setCameras] = useState<DetectedCamera[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [autoFocusEnabled, setAutoFocusEnabled] = useState(defaultAutoFocus);
  const [activeCooldownMs, setActiveCooldownMs] = useState(cooldownMs);
  const [manualCode, setManualCode] = useState("");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastScannedBanner, setLastScannedBanner] = useState<string | null>(
    null
  );

  useEffect(() => {
    setActiveCooldownMs(cooldownMs);
  }, [cooldownMs]);

  const playBeepAndVibrate = useCallback(() => {
    try {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate(50);
      }
    } catch {
      // Ignore vibration permission errors
    }

    if (!soundEnabled || typeof window === "undefined") return;

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(1850, ctx.currentTime);
      gain.gain.setValueAtTime(0.18, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.095);
      setTimeout(() => {
        void ctx.close().catch(() => undefined);
      }, 150);
    } catch {
      // Ignore audio context block before user gesture
    }
  }, [soundEnabled]);

  const handleDecoded = useCallback(
    (rawText: string, options?: { bypassCooldown?: boolean }) => {
      const normalized = extractBarcodeString(rawText);
      if (!normalized) return;

      const now = Date.now();
      if (
        !options?.bypassCooldown &&
        lastScanRef.current.code === normalized &&
        now - lastScanRef.current.at < activeCooldownMs
      ) {
        return;
      }

      lastScanRef.current = { code: normalized, at: now };
      playBeepAndVibrate();
      setLastScannedBanner(normalized);
      onScanRef.current(normalized, rawText);
    },
    [activeCooldownMs, playBeepAndVibrate]
  );

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    setTorchEnabled(false);
    setTorchSupported(false);
    setCameraActive(false);

    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
      } catch {
        // Ignore stop error if stream already closed
      }
      try {
        instance.clear();
      } catch {
        // Ignore clear error
      }
    }
  }, []);

  const getSupportedFormats = useCallback(
    (
      Formats: typeof import("html5-qrcode").Html5QrcodeSupportedFormats
    ) => [
      Formats.QR_CODE,
      Formats.CODE_128,
      Formats.CODE_39,
      Formats.EAN_13,
      Formats.EAN_8,
      Formats.UPC_A,
      Formats.UPC_E,
      Formats.ITF,
      Formats.CODABAR,
      Formats.DATA_MATRIX,
    ],
    []
  );

  const startCamera = useCallback(
    async (explicitCameraId?: string) => {
      if (cameraStarting) return;
      setCameraError(null);
      setCameraStarting(true);

      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
          "html5-qrcode"
        );

        await stopCamera();
        if (!isMountedRef.current) return;

        let detected: DetectedCamera[] = [];
        try {
          detected = await Html5Qrcode.getCameras();
        } catch {
          detected = [];
        }

        if (!isMountedRef.current) return;
        if (detected.length > 0) {
          setCameras(detected);
        }

        let targetCamera: string | MediaTrackConstraints;
        if (explicitCameraId) {
          targetCamera = explicitCameraId;
          setSelectedCameraId(explicitCameraId);
        } else if (
          selectedCameraId &&
          detected.some((c) => c.id === selectedCameraId)
        ) {
          targetCamera = selectedCameraId;
        } else if (detected.length > 0) {
          const preferred = pickPreferredCamera(detected);
          targetCamera = preferred ? preferred.id : detected[0].id;
          setSelectedCameraId(targetCamera);
        } else {
          targetCamera = { facingMode: "environment" };
        }

        const html5QrCode = new Html5Qrcode(containerId, {
          verbose: false,
          formatsToSupport: getSupportedFormats(Html5QrcodeSupportedFormats),
        });

        scannerRef.current = html5QrCode;

        const scanConfig = {
          fps: 12,
          qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const width = Math.max(180, Math.floor(minEdge * 0.78));
            return { width, height: Math.max(120, Math.floor(width * 0.65)) };
          },
          aspectRatio: 1.333,
        };

        try {
          await html5QrCode.start(
            targetCamera,
            scanConfig,
            (decodedText) => {
              handleDecoded(decodedText);
            },
            () => {
              // Per-frame miss is expected during live video scan
            }
          );
        } catch (primaryErr) {
          // If getCameras() was empty before permission and facingMode="environment"
          // is rejected by a laptop/desktop front webcam, retry with front camera.
          if (typeof targetCamera !== "string") {
            await html5QrCode.start(
              { facingMode: "user" },
              scanConfig,
              (decodedText) => {
                handleDecoded(decodedText);
              },
              () => {}
            );
          } else {
            throw primaryErr;
          }
        }

        if (!isMountedRef.current) {
          await stopCamera();
          return;
        }

        setCameraActive(true);

        // Refresh camera labels after permission grant so picker shows clear names
        if (detected.length === 0 || detected.every((c) => !c.label)) {
          try {
            const refreshed = await Html5Qrcode.getCameras();
            if (isMountedRef.current && refreshed.length > 0) {
              setCameras(refreshed);
              if (!selectedCameraId) {
                const preferred = pickPreferredCamera(refreshed);
                if (preferred) setSelectedCameraId(preferred.id);
              }
            }
          } catch {
            // Ignore post-start enumeration failures
          }
        }

        try {
          const capabilities = html5QrCode.getRunningTrackCameraCapabilities();
          const torch = capabilities.torchFeature();
          setTorchSupported(torch.isSupported());
        } catch {
          setTorchSupported(false);
        }
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? err.message
            : "Unable to access camera. Check browser permissions, upload a QR image, or use the barcode input."
        );
        await stopCamera();
      } finally {
        if (isMountedRef.current) {
          setCameraStarting(false);
        }
      }
    },
    [
      cameraStarting,
      containerId,
      getSupportedFormats,
      handleDecoded,
      selectedCameraId,
      stopCamera,
    ]
  );

  const handleCameraSwitch = async (nextCameraId: string) => {
    setSelectedCameraId(nextCameraId);
    if (cameraActive) {
      await startCamera(nextCameraId);
    }
  };

  const handleImageFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setCameraError(null);
    setImageScanning(true);
    let fileScanner: import("html5-qrcode").Html5Qrcode | null = null;
    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
        "html5-qrcode"
      );
      fileScanner = new Html5Qrcode(fileContainerId, {
        verbose: false,
        formatsToSupport: getSupportedFormats(Html5QrcodeSupportedFormats),
      });
      const decodedText = await fileScanner.scanFile(file, false);
      handleDecoded(decodedText, { bypassCooldown: true });
    } catch {
      setCameraError(
        "No readable QR code or barcode was detected in that image. Try a clearer image or enter the code manually."
      );
    } finally {
      try {
        fileScanner?.clear();
      } catch {
        // Ignore clear error
      }
      e.target.value = "";
      setImageScanning(false);
    }
  };

  const toggleTorch = async () => {
    const instance = scannerRef.current;
    if (!instance || !torchSupported) return;
    try {
      const torch = instance.getRunningTrackCameraCapabilities().torchFeature();
      const next = !torchEnabled;
      await torch.apply(next);
      setTorchEnabled(next);
    } catch {
      setTorchSupported(false);
    }
  };

  useEffect(() => {
    isMountedRef.current = true;
    if (autoStart) {
      void startCamera();
    }
    if (defaultAutoFocus) {
      manualInputRef.current?.focus();
    }
    return () => {
      isMountedRef.current = false;
      void stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    handleDecoded(trimmed, { bypassCooldown: true });
    setManualCode("");
    if (autoFocusEnabled) {
      requestAnimationFrame(() => manualInputRef.current?.focus());
    }
  }

  function handleToggleAutoFocus() {
    setAutoFocusEnabled((prev) => {
      const next = !prev;
      if (next) {
        requestAnimationFrame(() => manualInputRef.current?.focus());
      }
      return next;
    });
  }

  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm",
        className
      )}
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "h-2 w-2 rounded-full",
              cameraActive ? "animate-pulse bg-emerald-500" : "bg-slate-300"
            )}
          />
          <p className="text-xs font-bold uppercase tracking-wide text-slate-800">
            {title}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Cooldown control */}
          <select
            aria-label="Scan cooldown"
            title="Anti-double-scan cooldown"
            value={activeCooldownMs}
            onChange={(e) => setActiveCooldownMs(Number(e.target.value))}
            className="h-7 rounded-lg border border-slate-200 bg-white px-1.5 text-[11px] font-medium text-slate-700 outline-none"
          >
            <option value={500}>0.5s</option>
            <option value={1500}>1.5s</option>
            <option value={3000}>3.0s</option>
          </select>

          {/* Auto-focus toggle for USB laser gun workflows */}
          <button
            type="button"
            onClick={handleToggleAutoFocus}
            title={
              autoFocusEnabled
                ? "Auto-focus enabled for laser scanner"
                : "Enable auto-focus for laser scanner"
            }
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition",
              autoFocusEnabled
                ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                : "border-slate-200 text-slate-600 hover:bg-slate-100"
            )}
          >
            <Crosshair className="h-3 w-3" />
            <span className="hidden sm:inline">Focus</span>
          </button>

          {/* Beep sound toggle */}
          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            title={soundEnabled ? "Mute Beep" : "Enable Beep"}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
          >
            {soundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 text-emerald-600" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-slate-400" />
            )}
          </button>

          {cameraActive && torchSupported && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              title="Toggle Flashlight / Torch"
              className={cn(
                "inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition",
                torchEnabled
                  ? "border-amber-400 bg-amber-100 text-amber-900"
                  : "border-slate-200 text-slate-700 hover:bg-slate-100"
              )}
            >
              <Flashlight className="h-3 w-3" />
              Torch
            </button>
          )}

          {/* Scan QR Image file upload button */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handleImageFileChange(e)}
            className="hidden"
          />
          <button
            type="button"
            disabled={imageScanning}
            onClick={() => fileInputRef.current?.click()}
            title="Scan QR or barcode from an image file"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-60"
          >
            {imageScanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <ImageUp className="h-3.5 w-3.5 text-slate-600" />
            )}
            <span>{imageScanning ? "Reading..." : "Scan QR Image"}</span>
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={cameraStarting}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5 text-emerald-400" />
              {cameraStarting ? "Starting..." : "Camera Scan"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-[11px] font-semibold text-red-700 hover:bg-red-100"
            >
              <CameraOff className="h-3.5 w-3.5" />
              Stop Camera
            </button>
          )}
        </div>
      </div>

      {/* Camera Picker Dropdown when multiple cameras exist */}
      {cameras.length > 1 && (
        <div className="mb-2.5 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <Camera className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          <label
            htmlFor={`${containerId}-cam-select`}
            className="shrink-0 text-[11px] font-semibold text-slate-600"
          >
            Camera:
          </label>
          <select
            id={`${containerId}-cam-select`}
            value={selectedCameraId}
            onChange={(e) => void handleCameraSwitch(e.target.value)}
            className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none"
          >
            {cameras.map((cam, idx) => (
              <option key={cam.id} value={cam.id}>
                {cam.label || `Camera ${idx + 1}`}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Keyboard / USB Laser Gun / Manual Barcode Entry (Immediately Ready) */}
      <form onSubmit={handleManualSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Keyboard className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            ref={manualInputRef}
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 font-mono text-xs outline-none focus:border-slate-900"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          {actionLabel}
        </button>
      </form>

      {/* Isolated offscreen container for Scan QR Image */}
      <div id={fileContainerId} className="hidden" />

      {/* DOM-Isolated Scanner Viewport (Hidden when idle; expands cleanly when active) */}
      <div
        className={cn(
          "relative overflow-hidden rounded-xl bg-slate-950",
          cameraActive || cameraStarting ? "mt-2.5 block" : "hidden"
        )}
      >
        <div id={containerId} className="min-h-[220px] w-full" />
        {cameraStarting && !cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 px-4 text-center text-slate-300">
            <Camera className="h-6 w-6 animate-pulse text-emerald-400" />
            <p className="mt-2 text-xs font-medium text-slate-200">
              Initializing camera ({activeCooldownMs}ms cooldown)...
            </p>
          </div>
        )}
      </div>

      {cameraError && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
          {cameraError}
        </div>
      )}

      {lastScannedBanner && (
        <div className="mt-2 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-900">
          <span className="truncate">
            Last scan:{" "}
            <strong className="font-mono">{lastScannedBanner}</strong>
          </span>
          <span className="ml-2 shrink-0 text-[10px] text-emerald-700">
            {activeCooldownMs}ms cooldown
          </span>
        </div>
      )}
    </div>
  );
}
