import type { Metadata } from "next";
import { Petals } from "../petals";
import { Shop } from "../shop";

export const metadata: Metadata = {
  title: "Lint · the machine",
  description: "Scan a wallet, feed Lint its leftovers, and get AI credit you can call from code.",
};

export default function ShopPage() {
  return (
    <main className="page">
      <Petals />
      <Shop />
    </main>
  );
}
