"use client";

import { useActionState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowRight, Lock, ShieldCheck } from "lucide-react";
import { signInAction, type AuthActionState } from "@/app/actions/auth";

interface LoginFormProps {
  initialized: boolean;
  nextPath?: string;
  setupComplete?: boolean;
}

const initialState: AuthActionState = {};

export function LoginForm({
  initialized,
  nextPath,
  setupComplete,
}: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(
    signInAction,
    initialState
  );

  return (
    <div className="w-full max-w-md space-y-5">
      <div className="rounded-2xl border border-slate-200/90 bg-white p-8 shadow-xl shadow-slate-900/[0.04]">
        <div className="mb-6 flex items-center gap-3.5">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm ring-1 ring-slate-900/10">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Central Showroom HQ • Nepal
            </p>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Internal Supply Chain ERP
            </h1>
          </div>
        </div>

        {!initialized && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">
              First-Time System Setup Required
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              No Super Admin account exists yet. Initialize Central Showroom HQ
              before signing in.
            </p>
            <Link
              href="/setup"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-amber-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-800"
            >
              Initialize Super Admin
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        {setupComplete && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
            Super Admin provisioned successfully. Sign in below to enter the
            Command Center.
          </div>
        )}

        {state.error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{state.error}</span>
          </div>
        )}

        <form action={formAction} className="space-y-4">
          {nextPath && <input type="hidden" name="next" value={nextPath} />}

          <div>
            <label
              htmlFor="email"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Assigned Work Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="admin@showrooma.com.np"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <div>
            <label
              htmlFor="password"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              required
              autoComplete="current-password"
              placeholder="••••••••••••"
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
            />
          </div>

          <button
            type="submit"
            disabled={isPending}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {isPending ? "Verifying Credentials..." : "Sign In to ERP"}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-500">
          Private internal distribution system. Accounts are provisioned by
          Central Showroom Admins only.
        </div>
      </div>
    </div>
  );
}
