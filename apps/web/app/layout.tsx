import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";
import { DemoBanner } from "@/components/DemoBanner";

export const metadata: Metadata = {
  title: "Cletus — Personal AI Assistant",
  description: "Permission-governed, privacy-first personal AI assistant.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <DemoBanner />
        {children}
        <footer className="container" style={{ padding: "28px 20px 40px", color: "var(--muted)", fontSize: "0.8rem" }}>
          <div className="row between">
            <span>Cletus v1.0.0 — owner authority, least privilege, private by default.</span>
            <span>
              <Link href="/privacy">Privacy</Link> · <Link href="/security">Security</Link> · <Link href="/status">Status</Link>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
