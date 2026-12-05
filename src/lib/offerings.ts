import { isHash, type Hash, type Hex } from "viem";
import { CHAINS, getClient } from "./chains";
import { offeringText } from "./challenge";
import { STUDENT_POOL, getDb } from "./db";
import { claimDeposit } from "./deposits";
import { groq } from "./groq";
import { balanceOf, type Balance, type DepositRow } from "./ledger";
import { costOf } from "./metering";
import { AGENT } from "./policy";

export class OfferingError extends Error {}

export interface OfferingResult {
  deposits: DepositRow[];
  valueUsd: number;
  fortune: string | null;
  pool: Balance;
}

const FORTUNE_PROMPT = `You write omikuji, the fortune slips of Japanese shrines, for people who drop the crumbs of their crypto wallet into Lint's offering box. The crumbs buy AI for students.

Write one fortune in English. The first line is one luck level copied exactly, Japanese and English together: "大吉 Great blessing", "中吉 Middle blessing", "小吉 Small blessing", "吉 Blessing" or "末吉 Blessing yet to come". Then three short lines in English: one about their wallet, one about their work, one piece of everyday advice. Be warm, a little witty, and specific to what they gave.

Never mention investing, saving, returns, prices, markets or what to do with money: a fortune is not financial advice. Plain text, under 60 words.`;

/** The agent writes the fortune and pays for its own thinking. Returns null if the model is unavailable. */
async function drawFortune(deposits: DepositRow[], chain: string): Promise<string | null> {
  const ai = groq();
  if (!ai) return null;
  const gave = deposits.map((d) => ({ symbol: d.symbol, valueUsd: Number((d.value_usd ?? 0).toFixed(4)) }));
  try {
    const completion = await ai.chat.completions.create({
      model: AGENT.model,
      reasoning_effort: "low",
      max_completion_tokens: 600,
      messages: [
        { role: "system", content: FORTUNE_PROMPT },
        { role: "user", content: JSON.stringify({ chain, gave }) },
      ],
    });
    if (completion.usage) {
      getDb()
        .prepare("INSERT INTO agent_costs (run_id, kind, usd, note) VALUES (NULL, 'inference', ?, ?)")
        .run(costOf(AGENT.model, completion.usage), "Writing a fortune for an offering");
    }
    return completion.choices[0]?.message?.content?.trim() || null;
  } catch (err) {
    console.error("fortune failed", err);
    return null;
  }
}

/**
 * Puts a transaction's transfers in the offering box. The sender must sign, so nobody can give away
 * someone else's crumbs. Lint takes no cut: the full value goes to the student pool.
 */
export async function makeOffering(chainKey: string, txHash: string, signature: string): Promise<OfferingResult> {
  const info = CHAINS.find((c) => c.key === chainKey);
  if (!info) throw new OfferingError(`Unknown chain "${chainKey}".`);
  if (!isHash(txHash)) throw new OfferingError("That is not a transaction hash.");
  if (!/^0x[0-9a-fA-F]+$/.test(signature)) throw new OfferingError("Not a signature.");
  const db = getDb();

  const existing = db.prepare("SELECT fortune, value_usd FROM offerings WHERE chain = ? AND tx_hash = ?").get(info.key, txHash.toLowerCase()) as
    | { fortune: string | null; value_usd: number }
    | undefined;
  if (existing) {
    const deposits = db.prepare("SELECT * FROM deposits WHERE chain = ? AND tx_hash = ?").all(info.key, txHash.toLowerCase()) as unknown as DepositRow[];
    return { deposits, valueUsd: existing.value_usd, fortune: existing.fortune, pool: balanceOf(STUDENT_POOL) };
  }

  const client = getClient(info.key);
  let tx = null;
  for (let attempt = 0; attempt < 5 && !tx; attempt++) {
    tx = await client.getTransaction({ hash: txHash as Hash }).catch(() => null);
    if (!tx) await new Promise((r) => setTimeout(r, 2_000));
  }
  if (!tx) throw new OfferingError(`Could not find that transaction on ${info.name}.`);

  const signed = await client
    .verifyMessage({ address: tx.from, message: offeringText(info.key, txHash), signature: signature as Hex })
    .catch(() => false);
  if (!signed) throw new OfferingError("The signature is not from the wallet that sent the transaction.");

  const credited = db
    .prepare("SELECT COUNT(*) AS n FROM deposits WHERE chain = ? AND tx_hash = ? AND beneficiary != ?")
    .get(info.key, txHash.toLowerCase(), STUDENT_POOL) as { n: number };
  if (credited.n > 0) throw new OfferingError("Those transfers were already credited to you, so they can't be given now.");

  const deposits = await claimDeposit(info.key, txHash, { beneficiary: STUDENT_POOL, cut: 0, onlyFrom: tx.from });
  if (deposits.some((d) => d.beneficiary !== STUDENT_POOL)) {
    throw new OfferingError("Those transfers were already credited to you, so they can't be given now.");
  }

  const valueUsd = deposits.filter((d) => d.status === "credited").reduce((sum, d) => sum + d.credit_usd, 0);
  const fortune = await drawFortune(deposits, info.name);
  db.prepare("INSERT OR IGNORE INTO offerings (address, chain, tx_hash, value_usd, fortune) VALUES (?, ?, ?, ?, ?)").run(
    tx.from.toLowerCase(),
    info.key,
    txHash.toLowerCase(),
    valueUsd,
    fortune,
  );
  return { deposits, valueUsd, fortune, pool: balanceOf(STUDENT_POOL) };
}
