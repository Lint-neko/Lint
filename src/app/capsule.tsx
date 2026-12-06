"use client";

import { useCallback, useEffect, useState } from "react";
import type { AccountView } from "./feed";
import { count, usd } from "./format";

interface Tier {
  tier: string;
  share: number;
  chance: number;
}

interface Status {
  available: number;
  earned: number;
  untilNext: number;
  odds?: { every: number; tiers: Tier[] };
}

interface Prize {
  tier: string;
  share: number;
  bonusUsd: number;
  bonusPrompts: number;
}

const SPIN_MS = 1400;

/**
 * The capsule machine. Every five leftovers Lint credits earn one free crank, which gives back part
 * of the cut Lint kept on them. Cranks are earned, never sold, and the odds are printed on the front.
 */
export function CapsulePanel({
  address,
  refreshKey,
  onAccount,
}: {
  address: string | null;
  refreshKey: number;
  onAccount: (account: AccountView) => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [prize, setPrize] = useState<Prize | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!address) return setStatus(null);
    const res = await fetch(`/api/crank?address=${address}`);
    if (res.ok) setStatus(await res.json());
  }, [address]);

  useEffect(() => {
    load().catch(() => undefined);
  }, [load, refreshKey]);

  async function onTurn() {
    if (!address) return;
    setSpinning(true);
    setPrize(null);
    setError(null);
    const started = Date.now();
    try {
      const res = await fetch("/api/crank", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "The crank jammed.");
      // Let the handle finish its turn before the capsule drops.
      await new Promise((r) => setTimeout(r, Math.max(0, SPIN_MS - (Date.now() - started))));
      setPrize({ tier: body.crank.tier, share: body.crank.share, bonusUsd: body.crank.bonus_usd, bonusPrompts: body.bonusPrompts });
      setStatus((s) => ({ ...body.status, odds: s?.odds }));
      onAccount(body.account);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The crank jammed.");
    } finally {
      setSpinning(false);
    }
  }

  const tiers = status?.odds?.tiers;
  return (
    <div className="capsule-panel">
      <p className="panel-title">
        <span lang="ja" className="jp">
          ガチャ
        </span>{" "}
        Capsule machine
      </p>
      <div className={`capsule-window${spinning ? " spinning" : ""}`} aria-hidden="true">
        <span className="globe">
          {Array.from({ length: 9 }, (_, i) => (
            <span key={i} className={`globe-capsule g${i}`} />
          ))}
        </span>
        <span className="handle" />
        {prize && <span className={`capsule capsule-${prize.share >= 1 ? "jackpot" : prize.share >= 0.5 ? "great" : "plain"}`} />}
      </div>

      {prize && (
        <p className="prize" aria-live="polite">
          <strong>{prize.tier}!</strong> Lint gives back {Math.round(prize.share * 100)}% of its cut:{" "}
          {usd(prize.bonusUsd)}, about {count(prize.bonusPrompts)} prompts.
        </p>
      )}

      {status && status.available > 0 ? (
        <button className="crank-button" onClick={onTurn} disabled={spinning}>
          {spinning ? "Turning…" : `Turn the crank (${status.available} free)`}
        </button>
      ) : (
        <p className="muted small">
          {address && status
            ? `${status.untilNext} more credited leftover${status.untilNext === 1 ? "" : "s"} until your next free crank.`
            : "Every 5 leftovers Lint credits to you earns a free crank."}
        </p>
      )}
      {error && <p className="error">{error}</p>}

      {tiers && (
        <details className="odds">
          <summary>Odds</summary>
          <ul>
            {tiers.map((t) => (
              <li key={t.tier}>
                {t.tier}: {t.chance}% chance of {Math.round(t.share * 100)}% of Lint&apos;s cut back
              </li>
            ))}
          </ul>
          <p className="small">Cranks are earned, never sold, and paid from the agent&apos;s own cut.</p>
        </details>
      )}
    </div>
  );
}
