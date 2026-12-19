"use client";

import { Printer } from "lucide-react";

export function PrintButton({ label, className }: { label: string; className: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={className}>
      <Printer size={18} strokeWidth={1.9} aria-hidden="true" />
      {label}
    </button>
  );
}
