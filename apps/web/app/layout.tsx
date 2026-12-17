import type { Metadata, Viewport } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/newsreader";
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
    { media: "(prefers-color-scheme: light)", color: "#f5f5ee" },
    { media: "(prefers-color-scheme: dark)", color: "#101d19" },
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
