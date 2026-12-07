"use client";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { Building2, Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

export interface OrgComboboxOption {
  id: string;
  code: string;
  name: string;
  subtitle?: string;
  badge?: string;
}

export interface OrgComboboxProps {
  options: OrgComboboxOption[];
  value: string;
  onChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  allOptionLabel?: string;
  allOptionValue?: string;
  disabled?: boolean;
  className?: string;
}

const MAX_VISIBLE_OPTIONS = 80;

export function OrgCombobox({
  options,
  value,
  onChange,
  name,
  placeholder = "Search shop by name, code, or district...",
  allOptionLabel,
  allOptionValue = "",
  disabled = false,
  className,
}: OrgComboboxProps) {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.id === value) ?? null,
    [options, value]
  );

  const hasAllOption = Boolean(allOptionLabel);
  const isAllSelected = hasAllOption && value === allOptionValue;

  const indexedOptions = useMemo(
    () =>
      options.map((opt) => ({
        opt,
        searchKey: `${opt.code} ${opt.name} ${opt.subtitle ?? ""}`.toLowerCase(),
      })),
    [options]
  );

  const { visibleItems, totalMatches } = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    const matched: OrgComboboxOption[] = [];
    for (const entry of indexedOptions) {
      if (
        terms.length === 0 ||
        terms.every((t) => entry.searchKey.includes(t))
      ) {
        matched.push(entry.opt);
      }
    }

    const items: Array<
      | { kind: "all"; id: string; label: string }
      | { kind: "option"; option: OrgComboboxOption }
    > = [];

    if (
      hasAllOption &&
      allOptionLabel &&
      (terms.length === 0 ||
        terms.every((t) => allOptionLabel.toLowerCase().includes(t)))
    ) {
      items.push({ kind: "all", id: allOptionValue, label: allOptionLabel });
    }

    const remainingSlots = Math.max(0, MAX_VISIBLE_OPTIONS - items.length);
    for (const opt of matched.slice(0, remainingSlots)) {
      items.push({ kind: "option", option: opt });
    }

    return {
      visibleItems: items,
      totalMatches: matched.length,
    };
  }, [indexedOptions, query, hasAllOption, allOptionLabel, allOptionValue]);

  useEffect(() => {
    if (!open) return;

    function handleOutsideClick(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
        setQuery("");
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setHighlightedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-combo-index="${highlightedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [highlightedIndex, open]);

  function openDropdown() {
    if (disabled) return;
    setOpen(true);
    setQuery("");
    const currentIdx = visibleItems.findIndex((item) =>
      item.kind === "all"
        ? value === allOptionValue
        : item.option.id === value
    );
    setHighlightedIndex(currentIdx >= 0 ? currentIdx : 0);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  }

  function selectValue(nextValue: string) {
    onChange(nextValue);
    setOpen(false);
    setQuery("");
  }

  function handleClear() {
    if (disabled) return;
    onChange(hasAllOption ? allOptionValue : "");
    setQuery("");
    if (open) {
      inputRef.current?.focus();
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (!open) {
        openDropdown();
        return;
      }
      setHighlightedIndex((prev) =>
        visibleItems.length === 0 ? 0 : (prev + 1) % visibleItems.length
      );
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) {
        openDropdown();
        return;
      }
      setHighlightedIndex((prev) =>
        visibleItems.length === 0
          ? 0
          : (prev - 1 + visibleItems.length) % visibleItems.length
      );
    } else if (event.key === "Enter") {
      if (!open) {
        event.preventDefault();
        openDropdown();
        return;
      }
      event.preventDefault();
      const target = visibleItems[highlightedIndex];
      if (target) {
        selectValue(target.kind === "all" ? target.id : target.option.id);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      setQuery("");
    } else if (event.key === "Home" && open) {
      event.preventDefault();
      setHighlightedIndex(0);
    } else if (event.key === "End" && open && visibleItems.length > 0) {
      event.preventDefault();
      setHighlightedIndex(visibleItems.length - 1);
    }
  }

  const showClear =
    !disabled &&
    ((hasAllOption && value !== allOptionValue) || (!hasAllOption && value !== ""));

  return (
    <div ref={containerRef} className={cn("relative w-full", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}

      <div
        role="combobox"
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        className={cn(
          "flex min-h-10 w-full items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm shadow-xs transition-colors",
          open && "border-emerald-500 ring-2 ring-emerald-500/20",
          disabled && "cursor-not-allowed opacity-60 bg-slate-50"
        )}
      >
        {open ? (
          <Search className="h-4 w-4 shrink-0 text-emerald-600" />
        ) : (
          <Building2 className="h-4 w-4 shrink-0 text-slate-400" />
        )}

        {open ? (
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={disabled}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-autocomplete="list"
            aria-controls={listboxId}
            className="w-full min-w-0 border-none bg-transparent! p-0 text-sm text-slate-900 outline-none placeholder:text-slate-400"
          />
        ) : (
          <button
            type="button"
            disabled={disabled}
            onClick={openDropdown}
            className="flex w-full min-w-0 items-center justify-between gap-2 text-left outline-none"
          >
            {selectedOption ? (
              <span className="flex min-w-0 items-center gap-2 truncate">
                <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                  {selectedOption.code}
                </span>
                <span className="truncate font-medium text-slate-900">
                  {selectedOption.name}
                </span>
                {selectedOption.subtitle ? (
                  <span className="hidden truncate text-xs text-slate-500 sm:inline">
                    • {selectedOption.subtitle}
                  </span>
                ) : null}
              </span>
            ) : isAllSelected && allOptionLabel ? (
              <span className="truncate font-medium text-slate-800">
                {allOptionLabel}
              </span>
            ) : (
              <span className="truncate text-slate-400">{placeholder}</span>
            )}
          </button>
        )}

        <div className="flex shrink-0 items-center gap-1">
          {showClear ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                handleClear();
              }}
              aria-label="Clear selection"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}

          <button
            type="button"
            disabled={disabled}
            onClick={() => (open ? setOpen(false) : openDropdown())}
            aria-label={open ? "Close shop selector" : "Open shop selector"}
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <ChevronDown
              className={cn(
                "h-4 w-4 transition-transform duration-150",
                open && "rotate-180"
              )}
            />
          </button>
        </div>
      </div>

      {open ? (
        <div
          id={listboxId}
          ref={listRef}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1.5 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
        >
          {visibleItems.length === 0 ? (
            <div className="px-3 py-5 text-center text-xs text-slate-500">
              No matching shops found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            visibleItems.map((item, idx) => {
              const isHighlighted = idx === highlightedIndex;
              if (item.kind === "all") {
                const isSelected = value === allOptionValue;
                return (
                  <button
                    key="__all__"
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-combo-index={idx}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => selectValue(allOptionValue)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition-colors",
                      isHighlighted
                        ? "bg-emerald-50 text-emerald-900"
                        : "text-slate-700 hover:bg-slate-50",
                      isSelected && "font-semibold text-emerald-700"
                    )}
                  >
                    <span>{item.label}</span>
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                    ) : null}
                  </button>
                );
              }

              const opt = item.option;
              const isSelected = opt.id === value;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-combo-index={idx}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => selectValue(opt.id)}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors",
                    isHighlighted
                      ? "bg-emerald-50 text-emerald-900"
                      : "hover:bg-slate-50"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {opt.code}
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-900">
                        {opt.name}
                      </span>
                    </div>
                    {opt.subtitle ? (
                      <p className="mt-0.5 truncate text-[11px] text-slate-500">
                        {opt.subtitle}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {opt.badge ? (
                      <span className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                        {opt.badge}
                      </span>
                    ) : null}
                    {isSelected ? (
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                    ) : null}
                  </div>
                </button>
              );
            })
          )}

          {totalMatches > MAX_VISIBLE_OPTIONS ? (
            <div className="mt-1 border-t border-slate-100 px-2.5 py-1.5 text-[11px] text-slate-500">
              Showing top {MAX_VISIBLE_OPTIONS} of {totalMatches} matches — type
              to narrow results.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
