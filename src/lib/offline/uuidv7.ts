let lastTimestampMs = 0;
let lastCounter = 0;

/**
 * Generates an RFC-9562 monotonic UUIDv7 string so offline mutations sort
 * deterministically in chronological order when replayed to PostgreSQL.
 */
export function generateUUIDv7(nowMs: number = Date.now()): string {
  if (nowMs > lastTimestampMs) {
    lastTimestampMs = nowMs;
    const randSeed = new Uint16Array(1);
    globalThis.crypto.getRandomValues(randSeed);
    lastCounter = randSeed[0] & 0x0fff;
  } else {
    lastCounter = (lastCounter + 1) & 0x0fff;
    if (lastCounter === 0) {
      lastTimestampMs += 1;
    }
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);

  const ts = BigInt(lastTimestampMs);
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 (0111) + 12-bit monotonic counter in bytes[6..7]
  bytes[6] = 0x70 | ((lastCounter >> 8) & 0x0f);
  bytes[7] = lastCounter & 0xff;

  // Variant RFC 4122 (10xx)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    ""
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
