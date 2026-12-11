import type { Metadata } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { WalletProvider } from "@/components/wallet/wallet-provider";
import { DataSourceProvider } from "@/components/data/data-source-provider";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "MANDATE — Autonomous Capital Infrastructure",
    template: "%s | MANDATE",
  },
  description:
    "Policy-controlled smart vaults on Cardano, designed to automate portfolio rebalancing without surrendering custody.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${GeistSans.variable} ${GeistMono.variable} h-full dark`}
    >
      <body className="min-h-full flex flex-col bg-canvas text-fg-primary antialiased">
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <ThemeProvider>
          <DataSourceProvider>
            <WalletProvider>{children}</WalletProvider>
          </DataSourceProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
