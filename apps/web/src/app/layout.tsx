import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

// Nothing is rendered at build time: the API key is not there yet, and the "not configured" page would be kept for good.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: { default: "DXF Quote", template: "%s · DXF Quote" },
  description: "Upload a DXF drawing and get a price, a lead time and a PDF quote.",
};

const nav = "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans">
        <header className="border-b border-zinc-200 dark:border-zinc-800">
          <nav className="mx-auto flex max-w-6xl items-center gap-6 px-4 py-4 text-sm">
            <Link href="/" className="font-semibold">
              DXF Quote
            </Link>
            <Link href="/" className={nav}>
              New quote
            </Link>
            <Link href="/shop" prefetch={false} className={nav}>
              For the shop
            </Link>
          </nav>
        </header>
        <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
      </body>
    </html>
  );
}
