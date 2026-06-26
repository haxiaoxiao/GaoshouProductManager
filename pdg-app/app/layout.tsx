import type { Metadata } from "next";
import CopilotProvider from "@/components/copilot/CopilotProvider";
import "./globals.css";

export const metadata: Metadata = {
  title: "PDG - 产品演示生成器",
  description: "AI Native 产品演示材料自动生成平台",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="antialiased bg-background text-foreground">
        <CopilotProvider>{children}</CopilotProvider>
      </body>
    </html>
  );
}