import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "HomeCompass · 置业罗盘",
  description: "Home-buying decision assistant: budget guardrails, structured viewings and comparable-sales evidence",
  manifest: "/manifest.json",
  icons: { icon: "/icon.svg" }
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
