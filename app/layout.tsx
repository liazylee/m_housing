import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Athlone Home Assistant",
  description: "使用 SQLite 存储的 Athlone 买房辅助工具",
  manifest: "/manifest.json"
};

export const viewport: Viewport = {
  themeColor: "#2d5a4f",
  width: "device-width",
  initialScale: 1
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
