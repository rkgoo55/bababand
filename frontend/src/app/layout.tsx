import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Bababand SNS Studio",
  description: "バンド向けSNS一括管理・AI下書き生成・メンバー承認ワークフロー",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ja">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
