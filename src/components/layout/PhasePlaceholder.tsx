import Link from "next/link";
import { ArrowLeft, Layers } from "lucide-react";

interface PhasePlaceholderProps {
  phase: string;
  title: string;
  description: string;
  capabilities: string[];
}

export function PhasePlaceholder({
  phase,
  title,
  description,
  capabilities,
}: PhasePlaceholderProps) {
  return (
    <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
      <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
        <Layers className="h-3.5 w-3.5" />
        Scheduled in {phase}
      </div>
      <h1 className="mt-4 text-2xl font-bold text-slate-900">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{description}</p>

      <div className="mt-6 rounded-xl border border-slate-100 bg-slate-50 p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          PostgreSQL Schema & RPC Backing Already Live
        </p>
        <ul className="mt-3 space-y-2 text-sm text-slate-700">
          {capabilities.map((item) => (
            <li key={item} className="flex items-start gap-2">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Command Center
        </Link>
      </div>
    </div>
  );
}
