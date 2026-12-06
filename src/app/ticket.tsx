"use client";

import { useEffect, useState } from "react";
import { connectWallet, requestKey } from "./feed";

/** Where the key comes out: sign once to prove the wallet is yours, and the ticket prints. */
export function TicketTray({ walletAvailable, balanceUsd }: { walletAvailable: boolean; balanceUsd: number }) {
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => setOrigin(window.location.origin), []);

  async function onPrint() {
    setBusy(true);
    setError(null);
    try {
      const account = await connectWallet();
      const { key } = await requestKey(account);
      setIssued(key);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not print a ticket.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="tray">
      <p className="panel-title">
        <span lang="ja" className="jp">
          発券口
        </span>{" "}
        Ticket
      </p>
      {issued ? (
        <div className="ticket">
          <div className="ticket-head">
            <span className="ticket-kanji" lang="ja">
              食券
            </span>
            <span>
              LINT · API KEY
              <br />
              <span className="ticket-model">GPT-OSS on Groq</span>
            </span>
            <span className="ticket-seal" lang="ja" aria-label="Issued">
              発行
            </span>
          </div>
          <code className="ticket-key">{issued}</code>
          <p className="ticket-note">Copy it now. Lint keeps only a hash and can&apos;t show it again.</p>
          <p className="ticket-note">
            Base URL for any OpenAI-compatible tool: <code>{origin}/v1</code>
          </p>
          <pre>{`curl ${origin}/v1/chat/completions \\
  -H "Authorization: Bearer ${issued}" \\
  -H "content-type: application/json" \\
  -d '{"model":"openai/gpt-oss-120b",
       "reasoning_effort":"low",
       "max_completion_tokens":1024,
       "messages":[{"role":"user","content":"Hello"}]}'`}</pre>
        </div>
      ) : balanceUsd > 0 && walletAvailable ? (
        <>
          <button className="print-button" onClick={onPrint} disabled={busy}>
            {busy ? "Sign in your wallet…" : "Print my ticket"}
          </button>
          <p className="muted small">You sign a message to prove the wallet is yours. It costs nothing.</p>
        </>
      ) : balanceUsd > 0 ? (
        <p className="muted small">Open this page in a browser with a wallet to sign for your ticket.</p>
      ) : (
        <p className="muted small">Your ticket prints here once Lint has credited your leftovers.</p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
