"use client";

import { Check, ChevronDown, ImageOff } from "lucide-react";
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { LIST_CLASS, openBeside, optionClass } from "./floating";

/**
 * A dropdown in the PasalPal look, in place of the browser's own grey one
 * (developer, 2026-12-08: "match the style and theme"). The list opens in the
 * top layer, so nothing covers it, and flips upward near the bottom of the
 * screen. ARIA "select-only combobox": label it with <label htmlFor={id}>.
 *
 * Keyboard: Enter, Space, ↓ or ↑ open it; ↓/↑, Home/End move; Enter or Space
 * chooses; Escape closes; typing a letter jumps to the first choice starting
 * with it. With `name`, the value is sent with the form.
 */

/**
 * `photo`: a product's picture (pictures.ts), shown small before the label in
 * the list and in the box. Leave it out for choices that have no pictures.
 */
export type SelectOption = { value: string; label: string; photo?: string | null };

/** A small square picture, or an empty one with an icon when there is none. */
function Thumb({ url, size }: { url: string | null; size: string }) {
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt="" loading="lazy" decoding="async" className={`${size} shrink-0 rounded-md bg-surface object-contain`} />;
  }
  return (
    <span aria-hidden="true" className={`${size} flex shrink-0 items-center justify-center rounded-md bg-green-tint text-green`}>
      <ImageOff size={14} strokeWidth={1.5} />
    </span>
  );
}

type Props = {
  id?: string;
  name?: string;
  options: readonly SelectOption[];
  /** Controlled. Leave out and use `defaultValue` for a plain form field. */
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  /** Shown when nothing is chosen. */
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  /** Size of the box: "md" matches the forms' inputs (48px on a phone, 44px on a laptop). */
  size?: "md" | "sm";
  /** Draws the whole box in place of the usual one (the counter's big place name). */
  face?: ReactNode;
  className?: string;
};

export function Select({ id, name, options, value, defaultValue, onChange, placeholder, invalid, disabled, size = "md", face, className = "" }: Props) {
  const ownId = useId();
  const boxId = id ?? ownId;
  const listId = `${boxId}-list`;
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [own, setOwn] = useState(defaultValue ?? "");
  const chosen = value ?? own;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = options.findIndex((o) => o.value === chosen);

  useLayoutEffect(() => {
    if (!open || !button.current || !list.current) return;
    return openBeside(button.current, list.current);
  }, [open]);
  useLayoutEffect(() => {
    if (open) document.getElementById(`${boxId}-${active}`)?.scrollIntoView({ block: "nearest" });
  });

  function show() {
    if (disabled || !options.length) return;
    setActive(Math.max(selected, 0));
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    setOpen(false);
    if (!option) return;
    if (value === undefined) setOwn(option.value);
    if (option.value !== chosen) onChange?.(option.value);
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(key)) {
        event.preventDefault();
        show();
      }
      return;
    }
    if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      setActive((a) => Math.min(options.length - 1, Math.max(0, a + (key === "ArrowDown" ? 1 : -1))));
    } else if (key === "Home" || key === "End") {
      event.preventDefault();
      setActive(key === "Home" ? 0 : options.length - 1);
    } else if (key === "Enter" || key === " ") {
      event.preventDefault();
      choose(active);
    } else if (key === "Escape") {
      event.preventDefault();
      setOpen(false);
    } else if (key === "Tab") {
      setOpen(false);
    } else if (key.length === 1 && /\S/.test(key)) {
      const letter = key.toLowerCase();
      const after = options.findIndex((o, i) => i > active && o.label.toLowerCase().startsWith(letter));
      const first = options.findIndex((o) => o.label.toLowerCase().startsWith(letter));
      const next = after >= 0 ? after : first;
      if (next >= 0) setActive(next);
    }
  }

  const height = size === "md" ? "h-12 md:h-11 text-body" : "h-11 text-body-sm";

  return (
    <>
      <button
        ref={button}
        id={boxId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${boxId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
        className={face ? "block w-full rounded-card text-left text-charcoal" : `flex w-full items-center gap-2 rounded-control border border-input-border bg-surface pr-3 pl-4 text-left text-charcoal aria-expanded:border-green aria-expanded:outline-2 aria-expanded:outline-green aria-invalid:border-danger disabled:bg-surface-muted disabled:text-text-muted ${height} ${className}`}
      >
        {face ?? (
          <>
            {selected >= 0 && options[selected].photo !== undefined && <Thumb url={options[selected].photo ?? null} size="size-7" />}
            <span className={`min-w-0 flex-1 truncate ${selected < 0 ? "text-text-muted" : ""}`}>
              {selected >= 0 ? options[selected].label : (placeholder ?? "")}
            </span>
            <ChevronDown size={18} strokeWidth={1.9} aria-hidden="true" className={`shrink-0 text-text-muted transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
          </>
        )}
      </button>
      {name && <input type="hidden" name={name} value={chosen} />}

      <ul ref={list} id={listId} role="listbox" popover="manual" className={LIST_CLASS}>
        {options.map((option, index) => (
          <li
            key={option.value}
            id={`${boxId}-${index}`}
            role="option"
            aria-selected={index === selected}
            // Keep focus on the box, so the list doesn't close before the click counts.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
            onMouseMove={() => setActive(index)}
            className={optionClass(index === active)}
          >
            {option.photo !== undefined && <Thumb url={option.photo ?? null} size="size-9" />}
            <span className={`min-w-0 flex-1 truncate ${index === selected ? "font-semibold" : ""}`}>{option.label}</span>
            {index === selected && <Check size={18} strokeWidth={2} aria-hidden="true" className="shrink-0 text-green" />}
          </li>
        ))}
      </ul>
    </>
  );
}
