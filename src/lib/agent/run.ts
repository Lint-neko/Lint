import { erc20Abi, formatEther, formatUnits, getAddress, type Address } from "viem";
import type { ChainKey } from "../chains";
import { depositAddress } from "../config";
import { batch, exec, query } from "../db";
import { groq } from "../groq";
import { costOf } from "../metering";
import { AGENT } from "../policy";
import { ETH_PRICE_KEY, getPrices } from "../prices";
import { USDC, quoteSale } from "../uniswap";
import { sellForUsdc } from "./trade";
import { agentReader } from "./wallet";

export interface Decision {
  symbol: string;
  token: Address;
  amount: string;
  quoteUsd: number | null;
  gasFeeUsd: number | null;
  priceImpact: number | null;
  rulesAllowSell: boolean;
  ruleReason: string;
  action: "sell" | "hold";
  reason: string;
  sale?: { txHash: string; usdcOut: number; gasUsd: number };
  error?: string;
}

export interface RunReport {
  runId: number;
  chain: ChainKey;
  dryRun: boolean;
  decisions: Decision[];
  summary: string;
  inferenceUsd: number;
}

export class AgentError extends Error {}

let running = false;

interface InventoryItem {
  token: Address;
  symbol: string;
  decimals: number;
  /** What the agent may sell: its balance minus anything held for return to a user. */
  raw: bigint;
}

/**
 * What Lint may sell on a chain. The agent knows what it bought from its own deposit ledger, so it
 * reads only those tokens, from the node it sends through. Tokens held for return are never sold.
 */
async function sellableInventory(chain: ChainKey, lint: Address): Promise<InventoryItem[]> {
  const rows = await query<{ asset: string; symbol: string; decimals: number; status: string; amount_raw: string }>(
    "SELECT asset, symbol, decimals, status, amount_raw FROM deposits WHERE chain = ? AND asset != 'native'",
    [chain],
  );

  const byToken = new Map<Address, { symbol: string; decimals: number; heldRaw: bigint }>();
  for (const r of rows) {
    const token = getAddress(r.asset);
    if (token === USDC[chain]) continue; // already what Lint spends
    const entry = byToken.get(token) ?? { symbol: r.symbol, decimals: r.decimals, heldRaw: 0n };
    if (r.status === "held") entry.heldRaw += BigInt(r.amount_raw);
    byToken.set(token, entry);
  }

  const reader = agentReader(chain);
  const out: InventoryItem[] = [];
  for (const [token, meta] of byToken) {
    let balance: bigint;
    try {
      balance = await reader.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [lint] });
    } catch {
      throw new AgentError(`Could not read Lint's ${meta.symbol} balance on ${chain}; not trading on a partial view.`);
    }
    const sellable = balance - meta.heldRaw;
    if (sellable > 0n) out.push({ token, symbol: meta.symbol, decimals: meta.decimals, raw: sellable });
  }
  return out;
}

const SYSTEM_PROMPT = `You run the trading desk of Lint, an agent that buys small leftover token balances from people and pays them in AI credits. You now hold these tokens, and you need USDC to pay for the AI your customers use.

Hard rules have already checked each candidate against a live Uniswap quote. For every candidate the rules allow you to sell, decide whether to sell now or hold, and give one short reason a customer would understand. You may hold back a sale the rules allow, but you can never sell one the rules block. Holding costs nothing; selling turns a volatile token into the USDC you spend.

Reply with JSON only: {"decisions":[{"symbol":string,"action":"sell"|"hold","reason":string}],"summary":string}. The summary is one or two sentences for Lint's public books, written as the plan, for example "Selling USDT and AERO; holding BITCOIN until more pools." Nothing has been sold yet when you answer.`;

/** Asks the model to review the rule-approved sales. Its cost is the agent's own expense. */
async function think(decisions: Decision[], runIdHint: string): Promise<{ picks: Map<string, { action: string; reason: string }>; summary: string; cost: number } | null> {
  const ai = groq();
  if (!ai) return null;
  const candidates = decisions.map((d) => ({
    symbol: d.symbol,
    amount: d.amount,
    uniswapPaysUsd: d.quoteUsd,
    swapFeeUsd: d.gasFeeUsd,
    priceImpactPct: d.priceImpact,
    rulesAllowSell: d.rulesAllowSell,
    ruleNote: d.ruleReason,
  }));
  try {
    const completion = await ai.chat.completions.create({
      model: AGENT.model,
      reasoning_effort: "low",
      max_completion_tokens: 1500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: JSON.stringify({ candidates }) },
      ],
    });
    const cost = completion.usage ? costOf(AGENT.model, completion.usage) : 0;
    const parsed = JSON.parse(completion.choices[0]?.message?.content ?? "{}") as {
      decisions?: { symbol?: string; action?: string; reason?: string }[];
      summary?: string;
    };
    const picks = new Map<string, { action: string; reason: string }>();
    for (const d of parsed.decisions ?? []) {
      if (d.symbol && d.action && d.reason) picks.set(d.symbol, { action: d.action, reason: d.reason });
    }
    return { picks, summary: parsed.summary ?? "", cost };
  } catch (err) {
    console.error(`agent thinking failed (${runIdHint})`, err);
    return null;
  }
}

/**
 * One pass of Lint's agent on one chain: look at what it holds, quote each token on Uniswap, apply
 * the hard rules, let the model hold back anything it would rather keep, then sell the rest for USDC.
 */
export async function runAgent(chain: ChainKey, opts: { dryRun: boolean }): Promise<RunReport> {
  if (running) throw new AgentError("The agent is already running.");
  const lint = depositAddress();
  if (!lint) throw new AgentError("Lint's wallet is not set up.");
  running = true;
  try {
    const tokens = await sellableInventory(chain, lint);
    const ethUsd = (await getPrices([ETH_PRICE_KEY])).get(ETH_PRICE_KEY)?.usd ?? 0;

    const decisions: Decision[] = [];
    for (const h of tokens) {
      const token = h.token;
      const amount = formatUnits(h.raw, h.decimals);
      const quote = await quoteSale(chain, token, h.raw, lint);
      const base = { symbol: h.symbol, token, amount, action: "hold" as const };
      if (quote.kind !== "quote") {
        const why = quote.kind === "no_route" ? "Uniswap has no route for it right now." : "No Uniswap quote right now.";
        decisions.push({ ...base, quoteUsd: null, gasFeeUsd: null, priceImpact: null, rulesAllowSell: false, ruleReason: why, reason: why });
        continue;
      }
      const net = quote.outUsd - quote.gasFeeUsd;
      let ruleReason = `Uniswap pays $${quote.outUsd.toFixed(2)}, the swap costs $${quote.gasFeeUsd.toFixed(4)}, impact ${quote.priceImpact}%.`;
      let allowed = true;
      if (net < AGENT.minSaleUsd) {
        allowed = false;
        ruleReason = `Worth $${net.toFixed(2)} after the swap fee; waiting until at least $${AGENT.minSaleUsd} has pooled.`;
      } else if (quote.gasFeeUsd > AGENT.maxGasShare * quote.outUsd) {
        allowed = false;
        ruleReason = `The swap fee would be over ${AGENT.maxGasShare * 100}% of the proceeds; waiting for a bigger pile.`;
      } else if (quote.priceImpact > AGENT.maxImpactPct) {
        allowed = false;
        ruleReason = `Selling now would move the price ${quote.priceImpact}%; waiting.`;
      }
      decisions.push({
        ...base,
        quoteUsd: quote.outUsd,
        gasFeeUsd: quote.gasFeeUsd,
        priceImpact: quote.priceImpact,
        rulesAllowSell: allowed,
        ruleReason,
        reason: ruleReason,
      });
    }

    let summary = decisions.length === 0 ? "Nothing to sell: Lint holds no tokens on this chain." : "";
    let inferenceUsd = 0;
    if (decisions.some((d) => d.rulesAllowSell)) {
      const thought = await think(decisions, chain);
      if (thought) {
        inferenceUsd = thought.cost;
        summary = thought.summary;
        for (const d of decisions) {
          const pick = thought.picks.get(d.symbol);
          if (!d.rulesAllowSell) continue; // the model can never override a rule
          if (pick?.action === "hold") {
            d.action = "hold";
            d.reason = pick.reason;
          } else {
            d.action = "sell";
            d.reason = pick?.reason ?? d.ruleReason;
          }
        }
      } else {
        summary = "The model was unavailable, so the rules decided alone.";
        for (const d of decisions) if (d.rulesAllowSell) d.action = "sell";
      }
    } else if (decisions.length > 0) {
      summary = "Nothing is ready to sell yet; every pile is waiting to grow or for a better market.";
    }

    const runInsert = await exec("INSERT INTO agent_runs (chain, dry_run, decisions, summary) VALUES (?, ?, ?, ?)", [
      chain,
      opts.dryRun ? 1 : 0,
      JSON.stringify(decisions),
      summary,
    ]);
    const runId = Number(runInsert.lastInsertRowid);
    if (inferenceUsd > 0) {
      await exec("INSERT INTO agent_costs (run_id, kind, usd, note) VALUES (?, 'inference', ?, ?)", [
        runId,
        inferenceUsd,
        `Thinking about ${decisions.length} token(s) on ${chain}`,
      ]);
    }

    if (!opts.dryRun) {
      for (const d of decisions.filter((x) => x.action === "sell")) {
        const holding = tokens.find((h) => h.token === d.token)!;
        let sale: Awaited<ReturnType<typeof sellForUsdc>>;
        try {
          sale = await sellForUsdc(chain, d.token, holding.raw);
        } catch (err) {
          d.error = err instanceof Error ? err.message : String(err);
          continue;
        }
        // The swap is on chain now; note it before writing the books, so a database error
        // can't make a sale that happened look like one that failed.
        const gasUsd = Number(formatEther(sale.gasWei)) * ethUsd;
        d.sale = { txHash: sale.txHash, usdcOut: sale.usdcOut, gasUsd };
        try {
          await batch([
            {
              sql: `INSERT INTO sales (run_id, chain, token, symbol, amount_raw, usdc_out, gas_usd, tx_hash, approval_tx_hash, route)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              args: [runId, chain, d.token.toLowerCase(), d.symbol, sale.amountRaw.toString(), sale.usdcOut, gasUsd, sale.txHash, sale.approvalTxHash, sale.route],
            },
            { sql: "INSERT INTO agent_costs (run_id, kind, usd, note) VALUES (?, 'gas', ?, ?)", args: [runId, gasUsd, `Selling ${d.symbol}`] },
          ]);
        } catch (err) {
          console.error(`sale ${sale.txHash} happened but could not be written to the books`, err);
          d.error = `Sold (${sale.txHash}), but the books could not record it: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
      await exec("UPDATE agent_runs SET decisions = ? WHERE id = ?", [JSON.stringify(decisions), runId]);
    }

    return { runId, chain, dryRun: opts.dryRun, decisions, summary, inferenceUsd };
  } finally {
    running = false;
  }
}
