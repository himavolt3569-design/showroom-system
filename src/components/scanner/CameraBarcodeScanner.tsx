"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Camera,
  CameraOff,
  Flashlight,
  Keyboard,
  Volume2,
  VolumeX,
} from "lucide-react";
import { extractBarcodeString } from "@/lib/offline/syncEngine";
import { cn } from "@/lib/utils";

interface CameraBarcodeScannerProps {
  onScan: (barcodeString: string, rawPayload: string) => void;
  cooldownMs?: number;
  autoStart?: boolean;
  title?: string;
  placeholder?: string;
  className?: string;
}

export function CameraBarcodeScanner({
  onScan,
  cooldownMs = 1500,
  autoStart = false,
  title = "Camera & 1D Laser Barcode Scanner",
  placeholder = "Scan or type SRA-BAG-... and press Enter",
  className,
}: CameraBarcodeScannerProps) {
  const reactId = useId().replace(/:/g, "");
  const containerId = `sra-scanner-${reactId}`;

  const scannerRef = useRef<import("html5-qrcode").Html5Qrcode | null>(null);
  const lastScanRef = useRef<{ code: string; at: number }>({
    code: "",
    at: 0,
  });
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [manualCode, setManualCode] = useState("");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lastScannedBanner, setLastScannedBanner] = useState<string | null>(
    null
  );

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
    (rawText: string) => {
      const normalized = extractBarcodeString(rawText);
      if (!normalized) return;

      const now = Date.now();
      if (
        lastScanRef.current.code === normalized &&
        now - lastScanRef.current.at < cooldownMs
      ) {
        return;
      }

      lastScanRef.current = { code: normalized, at: now };
      playBeepAndVibrate();
      setLastScannedBanner(normalized);
      onScanRef.current(normalized, rawText);
    },
    [cooldownMs, playBeepAndVibrate]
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

  const startCamera = useCallback(async () => {
    if (cameraStarting || cameraActive) return;
    setCameraError(null);
    setCameraStarting(true);

    try {
      const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import(
        "html5-qrcode"
      );

      await stopCamera();

      const html5QrCode = new Html5Qrcode(containerId, {
        verbose: false,
        formatsToSupport: [
          Html5QrcodeSupportedFormats.QR_CODE,
          Html5QrcodeSupportedFormats.CODE_128,
          Html5QrcodeSupportedFormats.CODE_39,
          Html5QrcodeSupportedFormats.EAN_13,
          Html5QrcodeSupportedFormats.EAN_8,
          Html5QrcodeSupportedFormats.UPC_A,
        ],
      });

      scannerRef.current = html5QrCode;

      await html5QrCode.start(
        { facingMode: "environment" },
        {
          fps: 12,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const width = Math.max(180, Math.floor(minEdge * 0.78));
            return { width, height: Math.max(120, Math.floor(width * 0.65)) };
          },
          aspectRatio: 1.333,
        },
        (decodedText) => {
          handleDecoded(decodedText);
        },
        () => {
          // Per-frame miss is expected during live video scan
        }
      );

      setCameraActive(true);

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
          : "Unable to access rear camera. Check browser camera permissions or use the barcode input below."
      );
      await stopCamera();
    } finally {
      setCameraStarting(false);
    }
  }, [cameraActive, cameraStarting, containerId, handleDecoded, stopCamera]);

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
    if (autoStart) {
      void startCamera();
    }
    return () => {
      void stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = manualCode.trim();
    if (!trimmed) return;
    handleDecoded(trimmed);
    setManualCode("");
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

        <div className="flex items-center gap-1.5">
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
              onClick={toggleTorch}
              title="Toggle Flashlight / Torch"
              className={cn(
                "inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition",
                torchEnabled
                  ? "border-amber-400 bg-amber-100 text-amber-900"
                  : "border-slate-200 text-slate-700 hover:bg-slate-100"
              )}
            >
              <Flashlight className="h-3 w-3" />
              Torch
            </button>
          )}

          {!cameraActive ? (
            <button
              type="button"
              onClick={() => void startCamera()}
              disabled={cameraStarting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60"
            >
              <Camera className="h-3.5 w-3.5 text-emerald-400" />
              {cameraStarting ? "Starting..." : "Camera Scan"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
            >
              <CameraOff className="h-3.5 w-3.5" />
              Stop Camera
            </button>
          )}
        </div>
      </div>

      {/* Keyboard / USB Laser Gun / Manual Barcode Entry (Immediately Ready) */}
      <form onSubmit={handleManualSubmit} className="flex gap-2">
        <div className="relative flex-1">
          <Keyboard className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={manualCode}
            onChange={(e) => setManualCode(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-lg border border-slate-300 py-1.5 pl-9 pr-3 font-mono text-xs uppercase outline-none focus:border-slate-900"
          />
        </div>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
        >
          Add
        </button>
      </form>

      {/* DOM-Isolated Scanner Viewport (Hidden when idle; expands cleanly when active) */}
      <div
        className={cn(
          "relative overflow-hidden rounded-xl bg-slate-950",
          cameraActive || cameraStarting ? "mt-2.5 block" : "hidden"
        )}
      >
        <div
          id={containerId}
          className="min-h-[220px] w-full"
        />
        {cameraStarting && !cameraActive && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center bg-slate-950/90 px-4 text-center text-slate-300">
            <Camera className="h-6 w-6 animate-pulse text-emerald-400" />
            <p className="mt-2 text-xs font-medium text-slate-200">
              Initializing rear camera ({cooldownMs}ms anti-double-scan cooldown)...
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
          <span>
            Last scan:{" "}
            <strong className="font-mono">{lastScannedBanner}</strong>
          </span>
          <span className="text-[10px] text-emerald-700">
            {cooldownMs}ms cooldown
          </span>
        </div>
      )}
    </div>
  );
}
