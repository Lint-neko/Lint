"use client";

import { DaifukuchoCover, Omikuji } from "./decor";
import { usd } from "./format";
import { Neko, type Mood } from "./neko";

interface Decision {
  symbol: string;
  action: "sell" | "hold";
  reason: string;
  sale?: { txHash: string; usdcOut: number; gasUsd: number };
  error?: string;
}

export interface Books {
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
  recentRuns: {
    id: number;
    chain: string;
    dry_run: number;
    summary: string | null;
    created_at: string;
    decisions: Decision[];
  }[];
  studentPool: {
    offerings: number;
    givers: number;
    givenUsd: number;
    spentUsd: number;
    balanceUsd: number;
  };
  recentFortunes: { fortune: string; created_at: string }[];
}

const MOOD_TEXT: Record<Mood, { jp: string; en: string }> = {
  fed: { jp: "満腹", en: "Fed: paying its own way" },
  hungry: { jp: "腹ペコ", en: "Hungry: spending more than it earns" },
  waiting: { jp: "お昼寝中", en: "Napping: waiting for its first leftovers" },
};

export function BooksPanel({ books, mood }: { books: Books | null; mood: Mood }) {
  if (!books) return <section className="books" aria-busy="true" />;
  const lastRun = books.recentRuns[0];
  const m = MOOD_TEXT[mood];

  return (
    <section className="books" aria-label="The agent's books">
      <DaifukuchoCover />
      <div className="books-main">
        <div className="books-head">
          <Neko mood={mood} size={84} />
          <div>
            <h2>
              <span lang="ja" className="jp">
                大福帳
              </span>{" "}
              The agent&apos;s books
            </h2>
            <p className={`gauge gauge-${mood}`}>
              <span lang="ja" className="jp">
                {m.jp}
              </span>{" "}
              {m.en}
            </p>
          </div>
        </div>
        <p className="muted">
          A daifukuchō, the merchant&apos;s ledger, is literally a &ldquo;great fortune book&rdquo;. Lint keeps a small
          cut of every leftover and pays for its own gas and its own thinking out of it. The lucky cat shows how it is
          doing. Everything it earns and spends is here.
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
          <p className="panel-title">
            <span lang="ja" className="jp">
              奨学基金
            </span>{" "}
            Student pool
          </p>
          <p>
            {books.studentPool.offerings === 0
              ? "No offerings yet. Crumbs too small to credit can be given here, and they buy AI for students."
              : `${books.studentPool.givers} giver${books.studentPool.givers === 1 ? "" : "s"} put ${usd(books.studentPool.givenUsd)} of crumbs in the offering box. Students have used ${usd(books.studentPool.spentUsd)}; ${usd(books.studentPool.balanceUsd)} is left.`}
          </p>
          {books.recentFortunes[0] && <Omikuji text={books.recentFortunes[0].fortune} caption="Latest fortune" small />}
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
                  <strong>
                    {d.action === "sell" ? "Sell" : "Hold"} {d.symbol}:
                  </strong>{" "}
                  {d.reason}
                  {d.sale && ` Sold for ${usd(d.sale.usdcOut)}.`}
                  {d.error && ` Failed: ${d.error}`}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
