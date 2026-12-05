"use client";

import { useEffect, useState } from "react";
import { usd } from "./format";

interface Decision {
  symbol: string;
  action: "sell" | "hold";
  reason: string;
  sale?: { txHash: string; usdcOut: number; gasUsd: number };
  error?: string;
}

interface Books {
  leftoversBought: { count: number; valueUsd: number; creditedUsd: number };
  aiServed: { requests: number; costUsd: number };
  sales: { count: number; usdcOut: number; gasUsd: number };
  agent: {
    earnedUsd: number;
    spentOnThinkingUsd: number;
    spentOnGasUsd: number;
    givenBackInCranksUsd: number;
    cranksTurned: number;
    netUsd: number;
  };
  recentRuns: { id: number; chain: string; dry_run: number; summary: string | null; created_at: string; decisions: Decision[] }[];
  studentPool: { offerings: number; givers: number; givenUsd: number; spentUsd: number; balanceUsd: number };
  recentFortunes: { fortune: string; created_at: string }[];
}

/** The agent's gauge: fed when its cut covers its own gas and thinking, hungry when it doesn't. */
function mood(b: Books): { label: string; tone: "fed" | "hungry" | "waiting" } {
  if (b.leftoversBought.count === 0 && b.recentRuns.length === 0) return { label: "Waiting for its first leftovers", tone: "waiting" };
  return b.agent.netUsd >= 0 ? { label: "Fed: paying its own way", tone: "fed" } : { label: "Hungry: spending more than it earns", tone: "hungry" };
}

export function BooksPanel() {
  const [books, setBooks] = useState<Books | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/books")
        .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
        .then((b) => alive && setBooks(b))
        .catch(() => alive && setError(true));
    load();
    const id = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (error && !books) return null;
  if (!books) return <section className="books" aria-busy="true" />;

  const m = mood(books);
  const lastRun = books.recentRuns[0];

  return (
    <section className="books" aria-label="The agent's books">
      <div className="books-head">
        <h2>The agent&apos;s books</h2>
        <span className={`gauge gauge-${m.tone}`}>{m.label}</span>
      </div>
      <p className="muted">
        Lint keeps a small cut of every leftover and pays for its own gas and its own thinking out of it. Everything it
        earns and spends is here.
      </p>

      <dl className="ledger">
        <div>
          <dt>Leftovers bought</dt>
          <dd>
            {books.leftoversBought.count} worth {usd(books.leftoversBought.valueUsd)}
          </dd>
        </div>
        <div>
          <dt>Credited to people</dt>
          <dd>{usd(books.leftoversBought.creditedUsd)}</dd>
        </div>
        <div>
          <dt>AI served</dt>
          <dd>
            {books.aiServed.requests} requests, {usd(books.aiServed.costUsd)}
          </dd>
        </div>
        <div>
          <dt>Sold on Uniswap</dt>
          <dd>
            {books.sales.count} for {usd(books.sales.usdcOut)} USDC
          </dd>
        </div>
        <div>
          <dt>Agent earned (its cut)</dt>
          <dd>{usd(books.agent.earnedUsd)}</dd>
        </div>
        <div>
          <dt>Agent spent on gas</dt>
          <dd>{usd(books.agent.spentOnGasUsd)}</dd>
        </div>
        <div>
          <dt>Agent spent thinking</dt>
          <dd>{usd(books.agent.spentOnThinkingUsd)}</dd>
        </div>
        <div>
          <dt>Given back in cranks</dt>
          <dd>
            {usd(books.agent.givenBackInCranksUsd)} ({books.agent.cranksTurned} turned)
          </dd>
        </div>
        <div className="ledger-total">
          <dt>Agent net</dt>
          <dd>{usd(books.agent.netUsd)}</dd>
        </div>
      </dl>

      <div className="pool">
        <p className="panel-title">Student pool</p>
        <p>
          {books.studentPool.offerings === 0
            ? "No offerings yet. Crumbs too small to credit can be given here, and they buy AI for students."
            : `${books.studentPool.givers} giver${books.studentPool.givers === 1 ? "" : "s"} put ${usd(books.studentPool.givenUsd)} of crumbs in the offering box. Students have used ${usd(books.studentPool.spentUsd)}; ${usd(books.studentPool.balanceUsd)} is left.`}
        </p>
        {books.recentFortunes[0] && (
          <figure className="omikuji small-slip">
            <figcaption>Latest fortune</figcaption>
            <p>{books.recentFortunes[0].fortune}</p>
          </figure>
        )}
      </div>

      {lastRun && (
        <div className="last-run">
          <p className="panel-title">
            Last decision ({lastRun.chain}
            {lastRun.dry_run ? ", plan only" : ""}, {new Date(lastRun.created_at).toLocaleString()})
          </p>
          {lastRun.summary && <p>{lastRun.summary}</p>}
          <ul>
            {lastRun.decisions.map((d) => (
              <li key={d.symbol}>
                <strong>{d.action === "sell" ? "Sell" : "Hold"} {d.symbol}:</strong> {d.reason}
                {d.sale && ` Sold for ${usd(d.sale.usdcOut)}.`}
                {d.error && ` Failed: ${d.error}`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
