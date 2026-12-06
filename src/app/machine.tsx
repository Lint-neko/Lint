"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatUnits } from "viem";
import type { ChainKey } from "@/lib/chains";
import type { DepositRow } from "@/lib/ledger";
import type { ScanItem, ScanResult, Verdict } from "@/lib/scan";
import { claim, connectWallet, feedLeftovers, hasInjectedWallet, offerCrumbs, type AccountView, type FeedEvent } from "./feed";
import { count, usd } from "./format";
import { CapsulePanel } from "./capsule";
import { Noren, Omikuji, ShopBadge } from "./decor";
import { Neko, type Mood } from "./neko";
import { TicketTray } from "./ticket";

/** Each verdict is a hanko seal: the Japanese word in red ink, with the English beside it. */
const SEAL: Record<Verdict | "offerable", { jp: string; en: string }> = {
  accept: { jp: "受理", en: "ACCEPTED" },
  stuck: { jp: "立往生", en: "STUCK" },
  no_buyer: { jp: "買い手なし", en: "NO BUYER" },
  fees_eat_it: { jp: "手数料負け", en: "NOT WORTH IT" },
  crumb: { jp: "端数", en: "CRUMB" },
  no_price: { jp: "価格不明", en: "NO PRICE" },
  in_use: { jp: "使用中", en: "IN USE" },
  offerable: { jp: "奉納", en: "FOR THE BOX" },
};

/** A Japanese label with its English meaning, used for each part of the machine. */
function Label({ jp, en }: { jp: string; en: string }) {
  return (
    <>
      <span lang="ja" className="jp">
        {jp}
      </span>{" "}
      {en}
    </>
  );
}

/** The torii gate over the offering box. */
function Torii() {
  return (
    <svg className="torii" viewBox="0 0 64 48" width="44" height="33" aria-hidden="true">
      <path d="M2 8 Q 32 2 62 8 L 60 13 Q 32 8 4 13 Z" fill="var(--marquee)" />
      <rect x="8" y="16" width="48" height="4" fill="var(--marquee)" />
      <rect x="14" y="10" width="5" height="38" fill="var(--marquee)" />
      <rect x="45" y="10" width="5" height="38" fill="var(--marquee)" />
      <rect x="29" y="12" width="6" height="8" fill="var(--marquee)" />
    </svg>
  );
}

const CHAIN_NAME: Record<ChainKey, string> = {
  ethereum: "Ethereum",
  base: "Base",
  arbitrum: "Arbitrum",
  optimism: "Optimism",
  unichain: "Unichain",
};

/** The ramen-ticket menu: what a balance of prompts is good for. Prompt counts are rough. */
const MENU = [
  { jp: "質問ひとつ", label: "A quick question", prompts: 1 },
  { jp: "エラー解説", label: "Explain an error", prompts: 3 },
  { jp: "コードレビュー", label: "Review a pull request", prompts: 25 },
  { jp: "夜のコーディング", label: "An evening of coding help", prompts: 300 },
  { jp: "ひと月の勉強", label: "A month of study help", prompts: 3000 },
];

const REVEAL_MS = 110;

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
      if (event.status === "sign") return [`Sign in your wallet that these crumbs are a gift to the student pool (${chain}).`];
      return [`Waiting for ${chain} to confirm…`];
    case "credited":
      return event.deposits.map(depositLine);
    case "fortune":
      return [`Gave ${usd(event.valueUsd)} to the student pool, which now holds ${usd(event.poolUsd)}.`];
    case "failed":
      return [`${chain}: ${event.message}`];
  }
}

const LED_DIGITS = 7;

/** A seven-digit LED counter: unlit leading zeros stay dim, and it grows if the number does. */
function LedDigits({ value }: { value: number }) {
  const digits = String(Math.max(0, Math.floor(value)));
  const padding = "0".repeat(Math.max(0, LED_DIGITS - digits.length));
  return (
    <span className="display-digits" aria-label={count(value)}>
      <span className="off">{padding}</span>
      {digits}
    </span>
  );
}

function BeltItem({ item }: { item: ScanItem }) {
  return (
    <li className={`belt-item v-${item.verdict}${item.offerable ? " v-offerable" : ""}`}>
      <div className="belt-top">
        <span className="belt-token">
          {item.amount} {item.symbol}
        </span>
        <span className="belt-chain">{item.chainName}</span>
        <span className="belt-value">{usd(item.usd)}</span>
      </div>
      <div className="belt-bottom">
        <span className="stamp">
          <span lang="ja" className="seal">
            {SEAL[item.offerable ? "offerable" : item.verdict].jp}
          </span>
          <span className="seal-en">
            {SEAL[item.offerable ? "offerable" : item.verdict].en}
            {item.verdict === "accept" ? ` +${count(item.prompts)}` : ""}
          </span>
        </span>
        <span className="belt-reason">{item.reason}</span>
      </div>
    </li>
  );
}

function ManualClaim({ onClaimed }: { onClaimed: (account: AccountView, lines: string[]) => void }) {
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
      onClaimed(account, deposits.map(depositLine));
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

export function Machine({ mood, onActivity }: { mood: Mood; onActivity: () => void }) {
  const [input, setInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [shown, setShown] = useState(0);
  const [walletAvailable, setWalletAvailable] = useState(false);
  const [feeding, setFeeding] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [account, setAccount] = useState<AccountView | null>(null);
  const [offering, setOffering] = useState(false);
  const [fortunes, setFortunes] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => setWalletAvailable(hasInjectedWallet()), []);
  useEffect(() => () => {
    if (timer.current) clearInterval(timer.current);
  }, []);

  const leftovers = result?.items.filter((i) => i.verdict !== "in_use") ?? [];
  const inUse = result?.items.filter((i) => i.verdict === "in_use") ?? [];
  const revealed = leftovers.slice(0, shown);
  const offerPrompts = revealed.filter((i) => i.verdict === "accept").reduce((sum, i) => sum + i.prompts, 0);
  const doneRevealing = result !== null && shown >= leftovers.length;
  const displayPrompts = account ? account.prompts : offerPrompts;

  async function onScan(event: FormEvent) {
    event.preventDefault();
    if (!input.trim() || scanning) return;
    if (timer.current) clearInterval(timer.current);
    setScanning(true);
    setError(null);
    setResult(null);
    setShown(0);
    setLog([]);
    setAccount(null);
    try {
      const res = await fetch(`/api/scan?address=${encodeURIComponent(input.trim())}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "The scan failed.");
      const scan = body as ScanResult;
      setResult(scan);
      const total = scan.items.filter((i) => i.verdict !== "in_use").length;
      // Show the machine inspecting each leftover in turn; the verdicts are already final.
      timer.current = setInterval(() => {
        setShown((n) => {
          if (n + 1 >= total && timer.current) clearInterval(timer.current);
          return Math.min(n + 1, total);
        });
      }, REVEAL_MS);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The scan failed.");
    } finally {
      setScanning(false);
    }
  }

  async function onOffer() {
    if (!result?.depositAddress) return;
    setOffering(true);
    try {
      const connected = await connectWallet();
      if (connected.toLowerCase() !== result.address.toLowerCase()) {
        setLog((lines) => [...lines, `Your wallet is connected as ${connected}. Switch to ${result.address}, the wallet you scanned.`]);
        return;
      }
      await offerCrumbs(connected, result.items, result.depositAddress, (event) => {
        setLog((lines) => [...lines, ...eventLine(event)]);
        if (event.type === "fortune") {
          setFortunes((f) => [...f, event.fortune ?? "The fortune printer is out of paper. Your gift still went to the student pool."]);
        }
      });
    } catch (err) {
      setLog((lines) => [...lines, err instanceof Error ? err.message : String(err)]);
    } finally {
      setOffering(false);
      onActivity();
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
      onActivity();
    }
  }

  return (
    <section className="machine" aria-label="Lint machine">
      <div className="roof-cat">
        <Neko mood={mood} size={104} />
      </div>
      <header className="marquee">
        <span className="lantern lantern-left" aria-hidden="true">
          <span lang="ja">福</span>
        </span>
        <div className="marquee-text">
          <h1>
            LINT{" "}
            <span lang="ja" className="kana">
              リント
            </span>
          </h1>
          <p>
            <span lang="ja" className="proverb">
              残り物には福がある
            </span>{" "}
            <span className="proverb-en">There&apos;s luck in leftovers. Leftovers in, AI out.</span>
          </p>
        </div>
        <ShopBadge />
      </header>
      <Noren />

      <div className="machine-body">
        <div className="front">
          <div className="display" aria-live="polite">
            <span className="display-label">
              {account ? <Label jp="残高" en="Prompts in your balance" /> : <Label jp="プロンプト" en="Prompts on offer" />}
            </span>
            <LedDigits value={displayPrompts} />
            <span className="display-sub">
              {account
                ? `${usd(account.balanceUsd)} balance`
                : result
                  ? doneRevealing
                    ? `${usd(result.summary.creditUsd)} from ${result.summary.accepted} leftover${result.summary.accepted === 1 ? "" : "s"}`
                    : "Inspecting…"
                  : scanning
                    ? "Reading five chains…"
                    : "Insert a wallet"}
            </span>
            <span className="display-vertical" lang="ja" aria-hidden="true">
              残り物には福がある
            </span>
            {doneRevealing && (
              <span className="inspected-seal" lang="ja" aria-label="Inspected">
                検品済
              </span>
            )}
          </div>

          <form className="slot" onSubmit={onScan}>
            <label htmlFor="wallet" className="slot-label">
              <Label jp="投入口" en="Wallet address or ENS name" />
            </label>
            <div className="slot-row">
              <input
                id="wallet"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="0x… or name.eth"
                spellCheck={false}
                autoComplete="off"
              />
              <button type="submit" disabled={scanning}>
                {scanning ? "Reading…" : "Scan"}
              </button>
            </div>
            <p className="slot-note">Scanning signs nothing and moves nothing.</p>
          </form>

          {error && <p className="error">{error}</p>}

          {!result && !scanning && (
            <ol className="how">
              <li>
                <span className="how-num" lang="ja">
                  壱
                </span>
                <strong>
                  <span lang="ja">読む</span> Scan
                </strong>
                Lint reads five chains and checks every leftover against a live Uniswap quote.
              </li>
              <li>
                <span className="how-num" lang="ja">
                  弐
                </span>
                <strong>
                  <span lang="ja">入れる</span> Feed
                </strong>
                Send the ones it accepts from your wallet. Each credit is checked on-chain.
              </li>
              <li>
                <span className="how-num" lang="ja">
                  参
                </span>
                <strong>
                  <span lang="ja">受け取る</span> Ticket
                </strong>
                Sign once and get an API key for AI, paid for by what you fed it.
              </li>
            </ol>
          )}

          {result && (
            <div className="belt-wrap">
              <p className="belt-heading">
                {result.ensName ?? result.address}
                {leftovers.length === 0 && " has no leftovers Lint can see."}
              </p>
              {leftovers.length > 0 && (
                <ul className="belt" aria-live="polite">
                  {revealed.map((item) => (
                    <BeltItem key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
                  ))}
                </ul>
              )}
              {inUse.length > 0 && doneRevealing && (
                <details className="in-use">
                  <summary>
                    {inUse.length} balance{inUse.length === 1 ? "" : "s"} left alone: money in use
                  </summary>
                  <ul className="belt">
                    {inUse.map((item) => (
                      <BeltItem key={`${item.chain}:${item.token ?? "eth"}`} item={item} />
                    ))}
                  </ul>
                </details>
              )}
            </div>
          )}

          {result && doneRevealing && result.summary.accepted > 0 && (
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

          {result && doneRevealing && result.summary.offerable > 0 && result.depositAddress && (
            <div className="offering">
              <div className="offering-head">
                <Torii />
                <p className="panel-title">
                  <Label jp="賽銭箱" en="Offering box" />
                </p>
                <span className="saisen" aria-hidden="true">
                  <span lang="ja">賽銭</span>
                </span>
              </div>
              <p>
                {result.summary.offerable} crumb{result.summary.offerable === 1 ? "" : "s"} worth{" "}
                {usd(result.summary.offerableUsd)} {result.summary.offerable === 1 ? "is" : "are"} too small to credit but
                cheap to move. Give {result.summary.offerable === 1 ? "it" : "them"} to Lint&apos;s student pool, which buys AI
                for students, and draw a fortune. Lint takes no cut.
              </p>
              {walletAvailable ? (
                <button className="offer-button" onClick={onOffer} disabled={offering}>
                  {offering ? "Giving…" : "Give crumbs, draw a fortune"}
                </button>
              ) : (
                <p className="muted small">Open this page in a browser with a wallet to give crumbs.</p>
              )}
            </div>
          )}

          {fortunes.map((f, i) => (
            <Omikuji key={i} text={f} />
          ))}

          {log.length > 0 && (
            <ol className="receipt" aria-live="polite">
              {log.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ol>
          )}

          {result?.depositAddress && doneRevealing && (
            <details className="manual">
              <summary>Sent something from another app? Claim it</summary>
              <ManualClaim
                onClaimed={(view, lines) => {
                  setAccount(view);
                  setLog((current) => [...current, ...lines]);
                  onActivity();
                }}
              />
            </details>
          )}
        </div>

        <aside className="side">
          <div className="menu">
            <p className="panel-title">
              <Label jp="食券" en="What your prompts buy" />
            </p>
            <ul>
              {MENU.map((m) => {
                const lit = displayPrompts >= m.prompts;
                return (
                  <li key={m.label} className={lit ? "lit" : ""}>
                    <span className="lamp" aria-hidden="true" />
                    <span className="menu-label">
                      <span lang="ja" className="menu-jp">
                        {m.jp}
                      </span>
                      {m.label}
                    </span>
                    <span className="menu-cost">≈{count(m.prompts)}</span>
                  </li>
                );
              })}
            </ul>
          </div>

          <CapsulePanel
            address={result?.address ?? null}
            refreshKey={account ? account.creditUsd : 0}
            onAccount={(view) => {
              setAccount(view);
              onActivity();
            }}
          />

          <TicketTray walletAvailable={walletAvailable} balanceUsd={account?.balanceUsd ?? 0} />
        </aside>
      </div>

      {result && (
        <footer className="fine-print">
          <p>
            Chains read:{" "}
            {result.chains
              .map((c) => (!c.ok ? `${c.name} (unreachable)` : c.unreadTokens ? `${c.name} (${c.unreadTokens} tokens unread)` : c.name))
              .join(", ")}
            . Tokens are priced at what Uniswap will pay for them, after the swap fee and Lint&apos;s cut.
          </p>
          <p>
            A prompt means {count(result.assumptions.promptShape.inputTokens)} tokens in and{" "}
            {count(result.assumptions.promptShape.outputTokens)} out on {result.assumptions.modelLabel} at list price
            ({usd(result.assumptions.usdPerPrompt)}). Fees use live gas prices. Transfers over $
            {result.assumptions.policy.maxDepositUsd} are held for return, not credited.
          </p>
        </footer>
      )}
    </section>
  );
}
