"use client";

import { useEffect, useState } from "react";
import type { Books } from "./books-panel";
import { count, usd } from "./format";

/** A strip of the agent's real books on the landing page. Shows nothing made up while it loads. */
export function LiveBooks() {
  const [books, setBooks] = useState<Books | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch("/api/books")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then(setBooks)
      .catch(() => setFailed(true));
  }, []);

  if (failed) return null;
  const empty = books !== null && books.leftoversBought.count === 0 && books.aiServed.requests === 0;

  return (
    <section className="lp-live" aria-labelledby="live-h">
      <h2 id="live-h" className="lp-h2">
        <span lang="ja">大福帳</span> From the books, live
      </h2>
      <dl className="lp-live-grid">
        <div>
          <dt>Leftovers bought</dt>
          <dd>{books ? `${count(books.leftoversBought.count)} · ${usd(books.leftoversBought.valueUsd)}` : "…"}</dd>
        </div>
        <div>
          <dt>AI answers served</dt>
          <dd>{books ? count(books.aiServed.requests) : "…"}</dd>
        </div>
        <div>
          <dt>Sold on Uniswap</dt>
          <dd>{books ? `${count(books.sales.count)} · ${usd(books.sales.usdcOut)} USDC` : "…"}</dd>
        </div>
        <div>
          <dt>The agent&apos;s net</dt>
          <dd>{books ? usd(books.agent.netUsd) : "…"}</dd>
        </div>
      </dl>
      {empty && <p className="lp-small">The books open with the first leftover. Yours could be it.</p>}
    </section>
  );
}
