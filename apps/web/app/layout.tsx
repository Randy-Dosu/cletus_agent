import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "@fontsource-variable/inter";
import "./globals.css";
import { DemoBanner } from "@/components/DemoBanner";

export const metadata: Metadata = {
  title: "Cletus — Personal AI Assistant",
  description: "Permission-governed, privacy-first personal AI assistant. You decide what leaves.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f7f9" },
    { media: "(prefers-color-scheme: dark)", color: "#111318" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DemoBanner />
        {children}
        <footer className="public-foot container" style={{ maxWidth: 1120, margin: "0 auto" }}>
          <div className="row between">
            <span>Cletus — owner authority, least privilege, private by default.</span>
            <span>
              <Link href="/privacy">Privacy</Link> · <Link href="/security">Security</Link> · <Link href="/status">Status</Link> · <Link href="/login">Sign in</Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
