"use client";

import { useId, useState, useTransition } from "react";
import { Select } from "@/components/select";
import { SUMMARY_TIMES, clockText } from "@/lib/alert-rules";
import { fill, type Messages } from "@/lib/i18n";
import { setAgentCashDays, setSummaryTime } from "./actions";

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

/** "Agent holding cash: warn after N days" (T54, drawing "3 · Settings → General"). Super Admin; saves with Save. */
export function AgentDaysSetting({ value, text }: { value: number; text: Messages["settings"] }) {
  const id = useId();
  const [days, setDays] = useState(String(value));
  const [result, setResult] = useState<boolean | null>(null);
  const [pending, start] = useTransition();
  const n = Number(days);
  const valid = /^\d{1,2}$/.test(days.trim()) && n >= 1 && n <= 60;
  return (
    <form
      className="mt-3 flex flex-wrap items-end justify-between gap-3 border-b border-divider pb-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return setResult(false);
        start(async () => setResult((await setAgentCashDays(n)).ok));
      }}
    >
      <div className="min-w-0 flex-[1_1_16rem]">
        <label htmlFor={id} className="block text-body-sm font-medium">{text.agentDays}</label>
        <p className="text-caption font-normal text-text-muted">{text.agentDaysNote}</p>
      </div>
      <div className="flex w-full items-center gap-2 sm:w-56">
        <input id={id} inputMode="numeric" maxLength={2} value={days} aria-invalid={result === false || undefined}
          onChange={(e) => { setDays(e.target.value); setResult(null); }}
          className="h-11 w-16 rounded-control border border-input-border bg-surface px-3 text-body aria-invalid:border-danger" />
        <span className="text-body-sm text-text-muted">{text.agentDaysUnit}</span>
        <button type="submit" disabled={pending} className="ml-auto h-11 rounded-control bg-green px-4 font-semibold text-white disabled:opacity-70">{text.agentDaysSave}</button>
      </div>
      <p aria-live="polite" className="min-h-4 w-full text-right text-caption">
        {result === true && <span className="text-good">{text.summarySaved}</span>}
        {result === false && <span className="text-danger">{valid ? text.failed : text.agentDaysBad}</span>}
      </p>
    </form>
  );
}
