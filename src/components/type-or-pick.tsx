"use client";

import { Check, LoaderCircle, Plus, Search } from "lucide-react";
import { useId, useRef, useState, useTransition, type KeyboardEvent } from "react";
import { fill } from "@/lib/i18n";
import { matchOptions, validName, type NamedOption } from "@/lib/catalog-rules";

/**
 * The type-or-pick box (T8, spec Q10): type to find a category, sub-category or
 * brand; if nothing has that name, the last choice adds it. The same name in
 * other letter case picks the one that exists, never a copy.
 *
 * Keyboard: ↓/↑ move, Enter chooses (the exact match, else the highlighted
 * choice, else "Add"), Escape closes. ARIA combobox pattern with a listbox.
 */

export type TypeOrPickText = {
  /** "Add “{name}”" */
  add: string;
  adding: string;
  noMatch: string;
  /** "{count} more, keep typing" */
  more: string;
};

type Props<T extends NamedOption> = {
  label: string;
  options: readonly T[];
  text: TypeOrPickText;
  placeholder?: string;
  /** The one picked so far (a form field). Leave out for a "find or add" box that empties after each choice. */
  value?: T | null;
  /** Sends the picked id with a form. */
  name?: string;
  /** Something that exists was chosen. */
  onPick: (option: T) => void;
  /** Adds a new one; returns it, or null when it couldn't (the caller says why). Leave out to only pick. */
  onAdd?: (name: string) => Promise<T | null>;
  /** Small grey line under a choice, e.g. "3 sub-categories". */
  hint?: (option: T) => string | undefined;
  limit?: number;
  autoFocus?: boolean;
};

export function TypeOrPick<T extends NamedOption>({
  label, options, text, placeholder, value, name, onPick, onAdd, hint, limit = 8, autoFocus,
}: Props<T>) {
  const id = useId();
  const listId = `${id}-list`;
  const input = useRef<HTMLInputElement>(null);
  const [typed, setTyped] = useState(value?.name ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [adding, startAdding] = useTransition();

  const { exact, matches, total, canAdd } = matchOptions(options, typed, limit);
  const showAdd = Boolean(onAdd) && canAdd;
  const count = matches.length + (showAdd ? 1 : 0);
  const current = Math.min(active, Math.max(count - 1, 0));

  function choose(option: T) {
    setOpen(false);
    setTyped(value === undefined ? "" : option.name);
    onPick(option);
  }

  function add() {
    const newName = validName(typed);
    if (!onAdd || !newName) return;
    startAdding(async () => {
      const added = await onAdd(newName);
      if (added) {
        setOpen(false);
        setTyped(value === undefined ? "" : added.name);
      }
    });
  }

  function chooseAt(index: number) {
    if (index < matches.length) choose(matches[index]);
    else if (showAdd) add();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) return setOpen(true);
      if (count) setActive((current + (event.key === "ArrowDown" ? 1 : count - 1)) % count);
    } else if (event.key === "Enter") {
      event.preventDefault();
      if (adding) return;
      // Typing a name that exists always picks it, whatever is highlighted.
      if (exact && !open) choose(exact);
      else if (open && count) chooseAt(current);
      else if (exact) choose(exact);
      else if (showAdd) add();
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
    }
  }

  const optionId = (index: number) => `${id}-option-${index}`;
  const row = (on: boolean) =>
    `flex min-h-11 cursor-pointer items-center gap-2.5 rounded-control px-3 py-2 text-body-sm ${on ? "bg-green-tint text-green" : "text-charcoal"}`;

  return (
    <div className="relative">
      <label htmlFor={id} className="text-label">{label}</label>
      <div className="relative mt-1">
        <Search size={18} strokeWidth={1.9} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-text-muted" />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && count ? optionId(current) : undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          maxLength={60}
          value={typed}
          placeholder={placeholder}
          disabled={adding}
          onChange={(event) => {
            setTyped(event.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          className="h-11 w-full rounded-control border border-input-border bg-surface pr-10 pl-10 text-body-sm disabled:opacity-70"
        />
        {adding && <LoaderCircle size={18} strokeWidth={2} aria-hidden="true" className="absolute top-1/2 right-3.5 -translate-y-1/2 animate-spin text-green" />}
      </div>
      {name && <input type="hidden" name={name} value={value?.id ?? ""} />}

      <ul
        id={listId}
        role="listbox"
        aria-label={label}
        hidden={!open || (!count && !typed.trim())}
        className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-card border border-divider bg-surface p-1.5 shadow-sheet"
      >
        {matches.map((option, index) => {
          const isExact = option === exact;
          const extra = hint?.(option);
          return (
            <li
              key={option.id}
              id={optionId(index)}
              role="option"
              aria-selected={index === current}
              // Keep focus in the box, so the list doesn't close before the click counts.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(option)}
              onMouseMove={() => setActive(index)}
              className={row(index === current)}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{option.name}</span>
                {extra && <span className="block truncate text-caption text-text-muted">{extra}</span>}
              </span>
              {(isExact || value?.id === option.id) && <Check size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-green" />}
            </li>
          );
        })}
        {showAdd && (
          <li
            id={optionId(matches.length)}
            role="option"
            aria-selected={current === matches.length}
            onMouseDown={(event) => event.preventDefault()}
            onClick={add}
            onMouseMove={() => setActive(matches.length)}
            className={`${row(current === matches.length)} font-semibold text-green`}
          >
            <Plus size={18} strokeWidth={2} aria-hidden="true" className="shrink-0" />
            <span className="min-w-0 flex-1 truncate">{adding ? text.adding : fill(text.add, { name: validName(typed) ?? "" })}</span>
          </li>
        )}
        {!count && typed.trim() && <li className="px-3 py-2 text-body-sm text-text-muted">{text.noMatch}</li>}
        {total > matches.length && (
          <li aria-hidden="true" className="px-3 pt-1 pb-1.5 text-caption text-text-muted">{fill(text.more, { count: total - matches.length })}</li>
        )}
      </ul>
    </div>
  );
}
