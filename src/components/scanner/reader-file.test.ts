import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from "barcode-detector/ponyfill";
import { describe, expect, it } from "vitest";
import { READER_FILE } from "./camera-reader";

// The camera reader's .wasm file is served from our own site (public/zxing),
// not a CDN. After updating barcode-detector, copy the new file:
//   cp node_modules/.pnpm/barcode-detector@*/node_modules/zxing-wasm/dist/reader/zxing_reader.wasm public/zxing/zxing_reader-<version>.wasm
describe("camera reader file", () => {
  it("is in public/ for the installed zxing-wasm version, byte for byte", () => {
    expect(READER_FILE).toBe(`/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm`);
    const bytes = readFileSync(`public${READER_FILE}`);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(ZXING_WASM_SHA256);
  });
});
