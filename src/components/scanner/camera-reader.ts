// The camera's barcode reader (T17). Chrome on Android has one built in
// (BarcodeDetector); iPhone Safari and laptop browsers don't, so they use the
// `barcode-detector` package, which works the same way on top of zxing-wasm.
// Its .wasm file is served from our own site (public/zxing), never a CDN:
// reader-file.test.ts checks it matches the installed version.

export const READER_FILE = "/zxing/zxing_reader-3.1.8.wasm";

/** Our labels are Code 128; makers print EAN-13/EAN-8, UPC-A/UPC-E and sometimes Code 39. */
export const FORMATS = ["code_128", "ean_13", "ean_8", "upc_a", "upc_e", "code_39"] as const;

export type Detector = { detect(source: HTMLVideoElement | ImageBitmapSource): Promise<{ rawValue: string }[]> };

type DetectorClass = {
  new (options: { formats: string[] }): Detector;
  getSupportedFormats(): Promise<readonly string[]>;
};

let pending: Promise<Detector> | null = null;

/** One reader for the whole visit, made on first use. */
export function getDetector(): Promise<Detector> {
  pending ??= makeDetector().catch((e) => {
    pending = null;
    throw e;
  });
  return pending;
}

async function makeDetector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Native) {
    try {
      const supported = await Native.getSupportedFormats();
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.includes("code_128")) return new Native({ formats });
    } catch {
      // Some phones have the class but no reader behind it: use the package.
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  await prepareZXingModule({
    overrides: { locateFile: (path: string, prefix: string) => (path.endsWith(".wasm") ? READER_FILE : prefix + path) },
    fireImmediately: true,
  });
  return new BarcodeDetector({ formats: [...FORMATS] });
}

export type CameraProblem = "denied" | "noCamera" | "needsHttps" | "failed";

/** Why the camera didn't start, in words the scanner can show. */
export function cameraProblem(error: unknown): CameraProblem {
  if (typeof window !== "undefined" && (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia)) return "needsHttps";
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError") return "noCamera";
  return "failed";
}

/** The back camera, as sharp as a cheap phone gives without slowing down. */
export function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
}

/** A short beep and buzz, as at a shop counter. Quietly does nothing where sound or vibration isn't allowed. */
export function scanFeedback(): void {
  try {
    navigator.vibrate?.(40);
    const Ctx = window.AudioContext ?? (window as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const tone = ctx.createOscillator();
    const gain = ctx.createGain();
    tone.frequency.value = 1500;
    gain.gain.value = 0.08;
    tone.connect(gain).connect(ctx.destination);
    tone.start();
    tone.stop(ctx.currentTime + 0.08);
    tone.onended = () => void ctx.close();
  } catch {
    // No sound: the card still appears.
  }
}
