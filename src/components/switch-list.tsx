"use client";

import { CircleAlert, Lock } from "lucide-react";
import { useOptimistic, useState, useTransition } from "react";

/** One permission row: its label, whether it is on, and a note on why. */
export type SwitchRow = {
  key: string;
  label: string;
  on: boolean;
  disabled?: boolean;
  note?: string;
  /** "own" notes are highlighted (a person's own switch); "locked" shows a lock. */
  noteTone?: "muted" | "own" | "locked";
  tag?: string;
  /** Shows a small "Use role" button that calls onReset. */
  canReset?: boolean;
};

export type SwitchGroup = { title: string; rows: SwitchRow[] };

type Props = {
  groups: SwitchGroup[];
  onChange: (key: string, on: boolean) => Promise<{ ok: boolean }>;
  onReset?: (key: string) => Promise<{ ok: boolean }>;
  resetLabel?: string;
  failedText: string;
};

/**
 * Groups of on/off switches (DESIGN-SYSTEM: toggles for permissions). Flips
 * show at once and are saved in the background; a failed save flips back.
 */
export function SwitchList({ groups, onChange, onReset, resetLabel, failedText }: Props) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  const [optimistic, setOptimistic] = useOptimistic(
    new Map(groups.flatMap((g) => g.rows.map((r) => [r.key, r.on] as const))),
    (current, change: { key: string; on: boolean }) => new Map(current).set(change.key, change.on),
  );

  function flip(row: SwitchRow) {
    const next = !optimistic.get(row.key);
    setFailed(false);
    startTransition(async () => {
      setOptimistic({ key: row.key, on: next });
      const result = await onChange(row.key, next);
      if (!result.ok) setFailed(true);
    });
  }

  function reset(row: SwitchRow) {
    if (!onReset) return;
    setFailed(false);
    startTransition(async () => {
      const result = await onReset(row.key);
      if (!result.ok) setFailed(true);
    });
  }

  return (
    <div aria-busy={pending || undefined}>
      {failed && (
        <p role="alert" className="mb-3 flex gap-2 rounded-control bg-danger-bg px-4 py-3 text-body-sm text-danger">
          <CircleAlert size={18} strokeWidth={1.9} aria-hidden="true" className="mt-px shrink-0" />
          {failedText}
        </p>
      )}
      {groups.map((group) => (
        <section key={group.title} className="mt-4 first:mt-0">
          <h3 className="bg-surface-muted px-3 py-2 text-label font-semibold">{group.title}</h3>
          <ul>
            {group.rows.map((row) => {
              const on = optimistic.get(row.key) ?? row.on;
              const id = `switch-${row.key}`;
              return (
                <li key={row.key} className="flex items-center gap-3 border-t border-divider px-3 py-2.5 first:border-t-0">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={id} className="text-body-sm font-medium">
                      {row.label}
                      {row.tag && <span className="ml-2 rounded-full bg-info-bg px-2 py-0.5 text-caption text-info">{row.tag}</span>}
                    </label>
                    {row.note && (
                      <p
                        className={`flex items-center gap-1 text-caption ${
                          row.noteTone === "own" ? "text-burnt-orange" : "text-text-muted"
                        }`}
                      >
                        {row.noteTone === "locked" && <Lock size={12} strokeWidth={2} aria-hidden="true" />}
                        {row.note}
                        {row.canReset && onReset && (
                          <button
                            type="button"
                            onClick={() => reset(row)}
                            className="ml-1 font-semibold text-green underline-offset-2 hover:underline"
                          >
                            {resetLabel}
                          </button>
                        )}
                      </p>
                    )}
                  </div>
                  <button
                    id={id}
                    type="button"
                    role="switch"
                    aria-checked={on}
                    disabled={row.disabled}
                    onClick={() => flip(row)}
                    className={`relative h-6.5 w-11.5 shrink-0 rounded-full transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-50 ${
                      on ? "bg-green" : "bg-input-border"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`absolute top-0.75 left-0.75 size-5 rounded-full bg-white shadow-card transition-transform duration-150 motion-reduce:transition-none ${
                        on ? "translate-x-5" : ""
                      }`}
                    />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
