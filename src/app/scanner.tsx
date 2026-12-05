"use client";

import { useEffect, useState, type FormEvent } from "react";
import { formatUnits } from "viem";
import type { ChainKey } from "@/lib/chains";
import type { DepositRow } from "@/lib/ledger";
import type { ScanItem, ScanResult, Verdict } from "@/lib/scan";
import { claim, connectWallet, feedLeftovers, hasInjectedWallet, requestKey, type AccountView, type FeedEvent } from "./feed";

const VERDICT_LABEL: Record<Verdict, string> = {
  accept: "Takes it",
  stuck: "Stuck",
  no_buyer: "No buyer",
  fees_eat_it: "Not worth moving",
  crumb: "Crumb",
  no_price: "No price",
  in_use: "In use",
};

const CHAIN_NAME: Record<ChainKey, string> = {
  ethereum: "Ethereum",
  base: "Base",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
  unichain: "Unichain",
};

function usd(value: number | null): string {
  if (value === null) return "–";
  if (value >= 0.01 || value === 0) {
    return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  return `$${Number(value.toPrecision(1))}`;
}

function depositLine(d: DepositRow): string {
  const amount = Number(Number(formatUnits(BigInt(d.amount_raw), d.decimals)).toPrecision(6));
  return d.status === "credited"
    ? `Credited ${amount} ${d.symbol}: +${usd(d.credit_usd)}`
    : `Held ${amount} ${d.symbol}: ${d.note ?? "held for return"}`;
}

function eventLine(event: FeedEvent): string[] {
  const chain = CHAIN_NAME[event.chain];
  switch (event.type) {
    case "chain":
      if (event.status === "switching") return [`Switching your wallet to ${chain}…`];
      if (event.status === "confirm") return [`Confirm the transfer to Lint in your wallet (${chain}).`];
      return [`Waiting for ${chain} to confirm…`];
    case "credited":
      return event.deposits.map(depositLine);
    case "failed":
      return [`${chain}: ${event.message}`];
  }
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

function KeyPanel({ walletAvailable }: { walletAvailable: boolean }) {
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => setOrigin(window.location.origin), []);

  async function onGetKey() {
    setBusy(true);
    setError(null);
    try {
      const account = await connectWallet();
      const { key } = await requestKey(account);
      setIssued(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not get a key.");
    } finally {
      setBusy(false);
    }
  }

  if (!walletAvailable) return null;
  return (
    <div className="key-panel">
      {!issued ? (
        <>
          <button onClick={onGetKey} disabled={busy}>
            {busy ? "Waiting for your signature…" : "Get your API key"}
          </button>
          <p className="muted">You sign a message to prove the wallet is yours. Nothing is sent and it costs nothing.</p>
        </>
      ) : (
        <>
          <p>
            Your key. Copy it now: Lint only keeps a hash and cannot show it again.
          </p>
          <code className="key">{issued}</code>
          <p className="muted">
            It works in any tool that lets you set an OpenAI-compatible base URL: use <code>{origin}/v1</code>. Or try:
          </p>
          <pre>{`curl ${origin}/v1/chat/completions \\
  -H "Authorization: Bearer ${issued}" \\
  -H "content-type: application/json" \\
  -d '{"model":"openai/gpt-oss-120b","max_completion_tokens":1024,
       "reasoning_effort":"low",
       "messages":[{"role":"user","content":"Hello"}]}'`}</pre>
          <p className="muted">
            GPT-OSS models reason before answering, and reasoning is billed as output. Low reasoning effort keeps
            answers quick and cheap.
          </p>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function ManualClaim({ onAccount }: { onAccount: (account: AccountView, lines: string[]) => void }) {
  const [chain, setChain] = useState<ChainKey>("base");
  const [txHash, setTxHash] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { deposits, account } = await claim(chain, txHash.trim());
      onAccount(account, deposits.map(depositLine));
      setTxHash("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not claim that deposit.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="claim-form" onSubmit={onSubmit}>
      <select value={chain} onChange={(e) => setChain(e.target.value as ChainKey)} aria-label="Chain">
        {Object.entries(CHAIN_NAME).map(([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      <input
        value={txHash}
        onChange={(e) => setTxHash(e.target.value)}
        placeholder="Transaction hash 0x…"
        spellCheck={false}
        aria-label="Transaction hash"
      />
      <button type="submit" disabled={busy || !txHash.trim()}>
        {busy ? "Checking…" : "Claim"}
      </button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

export function Scanner() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [walletAvailable, setWalletAvailable] = useState(false);
  const [feeding, setFeeding] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [account, setAccount] = useState<AccountView | null>(null);

  useEffect(() => setWalletAvailable(hasInjectedWallet()), []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!input.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);
    setLog([]);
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

  async function onFeed() {
    if (!result?.depositAddress) return;
    setFeeding(true);
    setLog([]);
    try {
      const connected = await connectWallet();
      if (connected.toLowerCase() !== result.address.toLowerCase()) {
        setLog([`Your wallet is connected as ${connected}. Switch to ${result.address}, the wallet you scanned.`]);
        return;
      }
      await feedLeftovers(connected, result.items, result.depositAddress, (event) => {
        setLog((lines) => [...lines, ...eventLine(event)]);
        if (event.type === "credited") setAccount(event.account);
      });
      setLog((lines) => [...lines, "Done. Scan again to see what is left."]);
    } catch (err) {
      setLog((lines) => [...lines, err instanceof Error ? err.message : String(err)]);
    } finally {
      setFeeding(false);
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

          {result.summary.accepted > 0 && (
            <div className="feed">
              {!result.depositAddress ? (
                <p className="muted">Feeding is not open yet: Lint&apos;s wallet is not set up on this server.</p>
              ) : walletAvailable ? (
                <button className="feed-button" onClick={onFeed} disabled={feeding}>
                  {feeding ? "Feeding…" : `Feed ${result.summary.accepted} leftover${result.summary.accepted === 1 ? "" : "s"} to Lint`}
                </button>
              ) : (
                <p className="muted">
                  No browser wallet found. Send leftovers to <code>{result.depositAddress}</code> from any wallet, then
                  claim each transfer below.
                </p>
              )}
            </div>
          )}

          {(log.length > 0 || account) && (
            <div className="feed-log">
              {account && (
                <p className="balance">
                  Balance: <strong>{usd(account.balanceUsd)}</strong>, about {account.prompts.toLocaleString("en-US")} prompts
                </p>
              )}
              <ul>
                {log.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
              {account && account.balanceUsd > 0 && <KeyPanel walletAvailable={walletAvailable} />}
            </div>
          )}

          {leftovers.length > 0 && (
            <ul className="rows">
              {leftovers.map((item) => (
                <Row key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
              ))}
            </ul>
          )}

          {inUse.length > 0 && (
            <details className="in-use">
              <summary>
                {inUse.length} balance{inUse.length === 1 ? "" : "s"} that look like money in use
              </summary>
              <ul className="rows">
                {inUse.map((item) => (
                  <Row key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
                ))}
              </ul>
            </details>
          )}

          {result.depositAddress && (
            <details className="manual">
              <summary>Sent something from another app? Claim it</summary>
              <ManualClaim
                onAccount={(view, lines) => {
                  setAccount(view);
                  setLog((current) => [...current, ...lines]);
                }}
              />
            </details>
          )}

          <footer className="fine-print">
            <p>
              Chains:{" "}
              {result.chains
                .map((c) =>
                  !c.ok ? `${c.name} (unreachable)` : c.unreadTokens ? `${c.name} (${c.unreadTokens} tokens unread)` : c.name,
                )
                .join(", ")}
              . Covers ETH and every
              token on Uniswap&apos;s default list with a reliable price.
            </p>
            <p>
              A prompt here means {result.assumptions.promptShape.inputTokens.toLocaleString("en-US")} tokens in and{" "}
              {result.assumptions.promptShape.outputTokens.toLocaleString("en-US")} out on {result.assumptions.modelLabel}, at
              list prices as of {result.assumptions.modelPricesAsOf} ({usd(result.assumptions.usdPerPrompt)} each).
              Fees use live gas prices and are estimates. Transfers worth more than $
              {result.assumptions.policy.maxDepositUsd} are held for return, not credited.
            </p>
          </footer>
        </div>
      )}
    </section>
  );
}
