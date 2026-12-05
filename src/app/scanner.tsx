"use client";

import { useState, type FormEvent } from "react";
import type { ScanItem, ScanResult, Verdict } from "@/lib/scan";

const VERDICT_LABEL: Record<Verdict, string> = {
  accept: "Takes it",
  stuck: "Stuck",
  fees_eat_it: "Not worth moving",
  crumb: "Crumb",
  no_price: "No price",
  in_use: "In use",
};

function usd(value: number | null): string {
  if (value === null) return "–";
  if (value >= 0.01 || value === 0) {
    return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${Number(value.toPrecision(1))}`;
}

function Row({ item }: { item: ScanItem }) {
  return (
    <li className={`row verdict-${item.verdict}`}>
      <div className="row-main">
        <span className="token">
          {item.amount} {item.symbol}
        </span>
        <span className="chain">on {item.chainName}</span>
        <span className="value">{usd(item.usd)}</span>
      </div>
      <div className="row-verdict">
        <span className="badge">{VERDICT_LABEL[item.verdict]}</span>
        <span className="reason">{item.reason}</span>
      </div>
    </li>
  );
}

export function Scanner() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await fetch(`/api/scan?address=${encodeURIComponent(input.trim())}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "The scan failed.");
      setResult(body as ScanResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The scan failed.");
    } finally {
      setLoading(false);
    }
  }

  const leftovers = result?.items.filter((i) => i.verdict !== "in_use") ?? [];
  const inUse = result?.items.filter((i) => i.verdict === "in_use") ?? [];

  return (
    <section>
      <form className="scan-form" onSubmit={onSubmit}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="0x… or name.eth"
          spellCheck={false}
          autoComplete="off"
          aria-label="Wallet address or ENS name"
        />
        <button type="submit" disabled={loading}>
          {loading ? "Scanning…" : "Scan"}
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      {result && (
        <div className="result">
          <div className="summary">
            <p className="who">{result.ensName ?? result.address}</p>
            {result.summary.accepted > 0 ? (
              <p className="headline">
                {usd(result.summary.creditUsd)} in leftovers Lint will take, about{" "}
                <strong>{result.summary.prompts.toLocaleString("en-US")} prompts</strong> on{" "}
                {result.assumptions.modelLabel}.
              </p>
            ) : (
              <p className="headline">No leftovers Lint can take from this wallet right now.</p>
            )}
          </div>

          {leftovers.length > 0 && (
            <ul className="rows">
              {leftovers.map((item) => (
                <Row key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
              ))}
            </ul>
          )}

          {inUse.length > 0 && (
            <details className="in-use">
              <summary>{inUse.length} balance{inUse.length === 1 ? "" : "s"} that look like money in use</summary>
              <ul className="rows">
                {inUse.map((item) => (
                  <Row key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
                ))}
              </ul>
            </details>
          )}

          <footer className="fine-print">
            <p>
              Chains:{" "}
              {result.chains.map((c) => (c.ok ? c.name : `${c.name} (unreachable)`)).join(", ")}. Covers ETH and every
              token on Uniswap&apos;s default list with a reliable price.
            </p>
            <p>
              A prompt here means {result.assumptions.promptShape.inputTokens.toLocaleString("en-US")} tokens in and{" "}
              {result.assumptions.promptShape.outputTokens.toLocaleString("en-US")} out on {result.assumptions.modelLabel}, at
              list prices as of {result.assumptions.modelPricesAsOf} ({usd(result.assumptions.usdPerPrompt)} each).
              Fees use live gas prices and are estimates.
            </p>
          </footer>
        </div>
      )}
    </section>
  );
}
