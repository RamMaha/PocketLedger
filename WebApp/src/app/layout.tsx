import type { Metadata } from "next";
import { AppHeader } from "@/components/AppHeader";
import "./globals.css";

export const metadata: Metadata = {
  title: "Pocket Ledger",
  description: "Offline-first pocket ledger backed by Google Sheets",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-gray-100 text-slate-900 antialiased">
        <AppHeader />
        <main className="pt-20 px-4 sm:px-6">{children}</main>
      </body>
    </html>
  );
}
