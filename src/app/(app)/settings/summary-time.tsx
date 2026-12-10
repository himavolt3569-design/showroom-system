"use client";

import { useId, useState, useTransition } from "react";
import { Select } from "@/components/select";
import { SUMMARY_TIMES, clockText } from "@/lib/alert-rules";
import { fill, type Messages } from "@/lib/i18n";
import { setSummaryTime } from "./actions";

/** Super Admin picks when the daily sales summary appears in the bell (T25). Saves on change. */
export function SummaryTimeSetting({ value, text }: { value: string; text: Messages["settings"] }) {
  const id = useId();
  const [time, setTime] = useState(value);
  const [result, setResult] = useState<boolean | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-b border-divider pb-3">
      <div className="min-w-0 flex-[1_1_16rem]">
        <label htmlFor={id} className="block text-body-sm font-medium">{text.summaryTime}</label>
        <p className="text-caption font-normal text-text-muted">{text.summaryTimeNote}</p>
      </div>
      <div className="w-full sm:w-56">
        <Select
          id={id}
          size="sm"
          value={time}
          disabled={pending}
          options={summaryOptions(text)}
          onChange={(next) => {
            const before = time;
            setTime(next);
            setResult(null);
            start(async () => {
              const r = await setSummaryTime(next);
              if (!r.ok) setTime(before);
              setResult(r.ok);
            });
          }}
        />
        <p aria-live="polite" className="mt-1 min-h-4 text-caption">
          {result === true && <span className="text-good">{text.summarySaved}</span>}
          {result === false && <span className="text-danger">{text.failed}</span>}
        </p>
      </div>
    </div>
  );
}

function summaryOptions(text: Messages["settings"]) {
  return [
    { value: "", label: text.summaryNextMorning },
    ...SUMMARY_TIMES.map((t) => ({ value: t, label: fill(text.summaryAt, { time: clockText(t) }) })),
  ];
}
