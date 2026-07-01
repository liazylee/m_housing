import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "Athlone Home Assistant",
  description: "SQLite-backed home-buying assistant for Athlone",
  manifest: "/manifest.json"
};

export const viewport: Viewport = {
  themeColor: "#2d5a4f",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
