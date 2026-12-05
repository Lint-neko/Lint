import type { Metadata } from "next";
import { DotGothic16 } from "next/font/google";
import "./globals.css";

const dot = DotGothic16({ weight: "400", subsets: ["latin"], variable: "--font-dot", display: "swap" });

export const metadata: Metadata = {
  title: "Lint",
  description: "Lint turns the leftovers in your wallet into AI you can use.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={dot.variable}>
      <body>{children}</body>
    </html>
  );
}
