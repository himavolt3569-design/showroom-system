"use client";

import { useState } from "react";
import { bsPicker, pickBs, type BsChange } from "@/lib/dates";
import { formatAd, parseDay } from "@/lib/expiry";
import { fill, type Lang, type Messages } from "@/lib/i18n";
import { MONTH_NAMES } from "@/lib/nepali-date";
import { Select } from "./select";

/**
 * A date in the Nepali calendar (T21): Year | Month | Day dropdowns in one row,
 * with "= 11 Dec 2026" under them. The value going in and out is always AD
 * "YYYY-MM-DD" (or "" for no date), so forms and addresses don't change. The
 * rules (a real day, inside min/max) live in pickBs, src/lib/dates.ts.
 *
 * Label it with <label htmlFor={id}>: the label names the Year dropdown, and
 * each dropdown also says which part it is. With `name`, the AD date is sent
 * with a plain form.
 */

export type DateText = Messages["dates"];

export type DateInputProps = {
  id: string;
  /** The id of the field's outer label: groups the three dropdowns under it. */
  labelId?: string;
  name?: string;
  /** AD "YYYY-MM-DD" or "". Controlled; leave out and use `defaultValue` in a plain form. */
  value?: string;
  defaultValue?: string;
  onChange?: (ad: string) => void;
  /** Earliest and latest AD dates allowed ("" = no limit). */
  min?: string;
  max?: string;
  /** Each dropdown starts with "Any", and no date is a choice. */
  allowEmpty?: boolean;
  invalid?: boolean;
  text: DateText;
};

export function BsDateInput({ id, labelId, name, value, defaultValue, onChange, min = "", max = "", allowEmpty, invalid, lang, text }: DateInputProps & { lang: Lang }) {
  const [own, setOwn] = useState(defaultValue ?? "");
  const ad = value ?? own;
  const { bs, years, days } = bsPicker(ad, min, max);
  const day = parseDay(ad);

  function change(part: BsChange) {
    const next = pickBs(ad, part, min, max);
    if (value === undefined) setOwn(next);
    if (next !== ad) onChange?.(next);
  }
  const any = allowEmpty ? [{ value: "", label: text.any }] : [];
  const pick = (key: "year" | "month" | "day") => (v: string) => change(v === "" ? "any" : ({ [key]: Number(v) } as BsChange));

  return (
    <div className="flex flex-col gap-1">
      <div role="group" aria-labelledby={labelId} className="grid grid-cols-[minmax(0,6fr)_minmax(0,7fr)_minmax(0,5fr)] gap-2">
        <div>
          <label htmlFor={id} className="sr-only">{text.year}</label>
          <Select id={id} value={bs ? String(bs.year) : ""} onChange={pick("year")} invalid={invalid} placeholder={text.year}
            options={[...any, ...years.map((y) => ({ value: String(y), label: String(y) }))]} />
        </div>
        <div>
          <label htmlFor={`${id}-month`} className="sr-only">{text.month}</label>
          <Select id={`${id}-month`} value={bs ? String(bs.month) : ""} onChange={pick("month")} invalid={invalid} placeholder={text.month}
            options={[...any, ...MONTH_NAMES[lang].map((m, i) => ({ value: String(i + 1), label: m }))]} />
        </div>
        <div>
          <label htmlFor={`${id}-day`} className="sr-only">{text.day}</label>
          <Select id={`${id}-day`} value={bs ? String(bs.day) : ""} onChange={pick("day")} invalid={invalid} placeholder={text.day}
            options={[...any, ...Array.from({ length: days }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]} />
        </div>
      </div>
      {name && <input type="hidden" name={name} value={ad} />}
      <p aria-live="polite" className="text-caption text-text-muted">
        {day ? fill(text.isAd, { date: formatAd(day, lang) }) : ""}
      </p>
    </div>
  );
}
