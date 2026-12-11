import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { WalletProvider } from "@/components/wallet/wallet-provider";
import { DataSourceProvider } from "@/components/data/data-source-provider";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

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
      className={`${geistSans.variable} ${geistMono.variable} h-full dark`}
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
