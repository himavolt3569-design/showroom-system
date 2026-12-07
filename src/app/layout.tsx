import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "./globals.css";

// Poppins covers English and Nepali. next/font serves the files from our own site.
// Only the Latin files are preloaded; the Devanagari files download when Nepali text appears.
const poppins = Poppins({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-poppins",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PasalPal",
  description: "Stock, sales and money for Prem Sir's business",
};

export const viewport: Viewport = {
  themeColor: "#0F6B4F",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={poppins.variable}>
      <body className="min-h-dvh">{children}</body>
    </html>
  );
}
