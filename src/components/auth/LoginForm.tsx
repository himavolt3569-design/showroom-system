"use client";

import { useActionState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  Lock,
  ShieldCheck,
  Store,
} from "lucide-react";
import { signInAction, type AuthActionState } from "@/app/actions/auth";

interface LoginFormProps {
  initialized: boolean;
  nextPath?: string;
  setupComplete?: boolean;
  registered?: boolean;
  sessionInvalid?: boolean;
}

const initialState: AuthActionState = {};

export function LoginForm({
  initialized,
  nextPath,
  setupComplete,
  registered,
  sessionInvalid,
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
              Central Store HQ • Nepal
            </p>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Distribution &amp; Shop POS ERP
            </h1>
          </div>
        </div>

        {!initialized && (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-semibold text-amber-900">
              First-Time System Setup Required
            </p>
            <p className="mt-1 text-xs leading-relaxed text-amber-800">
              No Super Admin account exists yet. Initialize Central Store HQ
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

        {registered && (
          <div className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800">
            Shop account created successfully! Sign in below to open your shop
            dashboard and POS.
          </div>
        )}

        {sessionInvalid && !state.error && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-sm text-amber-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Your session expired or your shop/account is currently paused. Sign
              in again or contact Central Store HQ.
            </span>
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
              Email Address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              required
              autoComplete="email"
              placeholder="name@company.com"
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

        {initialized && (
          <div className="mt-6 border-t border-slate-100 pt-5">
            <p className="mb-2.5 text-center text-xs font-medium text-slate-500">
              Opening a new shop or partner retail counter?
            </p>
            <Link
              href="/register"
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-600/30 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 transition hover:border-emerald-600 hover:bg-emerald-100"
            >
              <Store className="h-4 w-4" />
              Register New Shop Account
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
