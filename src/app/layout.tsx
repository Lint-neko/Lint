import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Lint",
  description: "Lint turns the leftovers in your wallet into AI you can use.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
