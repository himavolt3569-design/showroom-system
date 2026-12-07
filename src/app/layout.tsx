import type { Metadata, Viewport } from "next";
import { JetBrains_Mono, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Central Store & Shop ERP — Inventory, QR POS & Finance",
  description:
    "Multi-tenant, offline-first inventory, QR POS, dispatch, and financial settlement ERP for Central Store HQ and Partner Shops across all 7 provinces of Nepal.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0f172a",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen overflow-x-clip bg-slate-50/70 font-sans text-slate-900 antialiased selection:bg-emerald-500/15 selection:text-emerald-900">
        {children}
      </body>
    </html>
  );
}
