import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_ROWS, warnIfCut } from "./max-rows";

describe("MAX_ROWS", () => {
  it("matches max_rows in supabase/config.jsonc", () => {
    const config = readFileSync("supabase/config.jsonc", "utf8");
    expect(Number(config.match(/"max_rows":\s*(\d+)/)?.[1])).toBe(MAX_ROWS);
  });
});

describe("warnIfCut", () => {
  afterEach(() => vi.restoreAllMocks());

  it("logs only when a read comes back at the limit", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    warnIfCut("sizes", new Array(MAX_ROWS - 1));
    warnIfCut("sizes", null);
    expect(log).not.toHaveBeenCalled();
    warnIfCut("sizes", new Array(MAX_ROWS));
    expect(log).toHaveBeenCalledOnce();
  });
});
