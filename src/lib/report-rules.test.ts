import { describe, expect, it } from "vitest";
import { csvCell, lateGroup, toCsv, totalRow, type Column } from "./report-rules";

describe("csvCell", () => {
  it("writes paisa as rupees with two decimals", () => {
    expect(csvCell(123450, "money")).toBe("1234.50");
    expect(csvCell(-500, "money")).toBe("-5.00");
  });

  it("stops Excel running a name as a formula", () => {
    expect(csvCell("=HYPERLINK(\"x\")", "text")).toBe("\"'=HYPERLINK(\"\"x\"\")\"");
    expect(csvCell("+977", "text")).toBe("'+977");
    expect(csvCell("-5", "text")).toBe("'-5");
    expect(csvCell("@sum", "text")).toBe("'@sum");
  });

  it("quotes commas and new lines, leaves plain text alone", () => {
    expect(csvCell("Ram, Shyam", "text")).toBe("\"Ram, Shyam\"");
    expect(csvCell("a\nb", "text")).toBe("\"a\nb\"");
    expect(csvCell("नेपाल पसल", "text")).toBe("नेपाल पसल");
    expect(csvCell(null, "money")).toBe("");
  });
});

describe("toCsv", () => {
  it("puts every table with its header and total, after a BOM", () => {
    const columns: Column[] = [{ label: "Shop", kind: "text" }, { label: "Owed", kind: "money" }];
    const csv = toCsv("Shops owe", [{ title: "By shop", columns, rows: [["A", 1000]], total: ["Total", 1000] }]);
    expect(csv).toBe("﻿Shops owe\r\n\r\nBy shop\r\nShop,Owed\r\nA,10.00\r\nTotal,10.00\r\n");
  });
});

describe("lateGroup", () => {
  it("splits by days late: not yet, 1–30, 31–60, 60+", () => {
    expect([null, -3, 0, 1, 30, 31, 60, 61, 400].map(lateGroup)).toEqual([0, 0, 0, 1, 1, 2, 2, 3, 3]);
  });
});

describe("totalRow", () => {
  it("adds money and count columns only", () => {
    const columns: Column[] = [{ label: "A", kind: "text" }, { label: "B", kind: "count" }, { label: "C", kind: "pct" }, { label: "D", kind: "money" }];
    expect(totalRow("Total", columns, [["x", 2, 10, 100], ["y", 3, 20, null]])).toEqual(["Total", 5, null, 100]);
  });
});
