import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { PulseProvider } from "@/components/shared/pulse-provider";
import "./globals.css";
import "./signature.css";
import "../styles/design-system.css";

const geistSans = Geist({
  subsets: ["latin"],
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
});

const appUrl =
  process.env.NEXT_PUBLIC_APP_URL ??
  (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(appUrl),
  title: "Pulse — Open-source project health",
  description:
    "Explore repository health, visualize software architecture, and uncover meaningful insights with AI-powered analysis.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body>
        <PulseProvider>{children}</PulseProvider>
      </body>
    </html>
  );
}
