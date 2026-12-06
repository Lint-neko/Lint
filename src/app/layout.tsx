import type { Metadata } from "next";
import { DotGothic16, Yuji_Syuku } from "next/font/google";
import "./globals.css";

// Japanese fonts are split by character range and fetched on demand, so they are not preloaded.
const dot = DotGothic16({ weight: "400", variable: "--font-dot", display: "swap", preload: false });
const brush = Yuji_Syuku({ weight: "400", variable: "--font-brush", display: "swap", preload: false });

export const metadata: Metadata = {
  title: "Lint",
  description: "Lint turns the leftovers in your wallet into AI you can use. 残り物には福がある: there's luck in leftovers.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${dot.variable} ${brush.variable}`}>
      <body>{children}</body>
    </html>
  );
}
