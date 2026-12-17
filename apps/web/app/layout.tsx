import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { DemoBanner } from "@/components/DemoBanner";

export const metadata: Metadata = {
  metadataBase: new URL("https://cletusai.vercel.app"),
  title: "Cletus — Personal AI Assistant",
  description: "Cletus is a personal AI assistant for chat, research, tasks and more, with privacy controls and approvals for sensitive actions.",
  openGraph: {
    type: "website",
    siteName: "Cletus",
    title: "Cletus — Personal AI Assistant",
    description: "Chat, research and manage tasks with your personal AI assistant.",
    url: "https://cletusai.vercel.app/",
  },
  twitter: {
    card: "summary",
    title: "Cletus — Personal AI Assistant",
    description: "Chat, research and manage tasks with your personal AI assistant.",
  },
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
      </body>
    </html>
  );
}
