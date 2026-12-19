// Reports (2026-12-19-reports-design.md): the tables a report page shows and
// its CSV export are the same data, so the CSV can never hold more than the page.

export type Cell = string | number | null;
/** money = paisa (shown as Rs, exported as rupees); count = a plain number; pct = one decimal. */
export type ColumnKind = "text" | "money" | "count" | "pct";
export type Column = { label: string; kind: ColumnKind };
export type Table = { title: string; columns: Column[]; rows: Cell[][]; total?: Cell[] };

// A text cell starting with one of these is run as a formula by Excel (CSV injection).
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: Cell, kind: ColumnKind): string {
  if (value === null || value === "") return "";
  if (typeof value === "number") return kind === "money" ? (value / 100).toFixed(2) : String(value);
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

/** One CSV holding every table: its title, a header line, the rows and the total, a blank line between tables. */
export function toCsv(title: string, tables: readonly Table[]): string {
  const lines: string[] = [csvCell(title, "text")];
  for (const t of tables) {
    const line = (row: readonly Cell[]) => row.map((v, i) => csvCell(v, t.columns[i]?.kind ?? "text")).join(",");
    lines.push("", csvCell(t.title, "text"), t.columns.map((c) => csvCell(c.label, "text")).join(","), ...t.rows.map(line));
    if (t.total) lines.push(line(t.total));
  }
  // The BOM makes Excel read Nepali letters as UTF-8.
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** Which "how late" group a shop bill is in: 0 not late yet, 1 = 1–30 days, 2 = 31–60, 3 = more than 60. */
export function lateGroup(lateDays: number | null): 0 | 1 | 2 | 3 {
  if (lateDays === null || lateDays <= 0) return 0;
  if (lateDays <= 30) return 1;
  return lateDays <= 60 ? 2 : 3;
}

/** One table's total line: "Total" then the sum of each money/count column. */
export function totalRow(label: string, columns: readonly Column[], rows: readonly Cell[][]): Cell[] {
  return columns.map((c, i) =>
    i === 0 ? label : c.kind === "money" || c.kind === "count" ? rows.reduce<number>((s, r) => s + (typeof r[i] === "number" ? (r[i] as number) : 0), 0) : null,
  );
}
