import { getDb } from "./db";

/**
 * Lint's public books. What the agent earns is its cut: the gap between what leftovers were worth
 * and what it credited for them. What it spends is its own gas and its own thinking.
 */
export function books() {
  const db = getDb();
  const one = <T>(sql: string) => db.prepare(sql).get() as T;

  const deposits = one<{ n: number; value: number; credited: number }>(
    "SELECT COUNT(*) AS n, COALESCE(SUM(value_usd), 0) AS value, COALESCE(SUM(credit_usd), 0) AS credited FROM deposits WHERE status = 'credited'",
  );
  const held = one<{ n: number; value: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(value_usd), 0) AS value FROM deposits WHERE status = 'held'");
  const usage = one<{ n: number; cost: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS cost FROM usage");
  const sales = one<{ n: number; usdc: number; gas: number }>(
    "SELECT COUNT(*) AS n, COALESCE(SUM(usdc_out), 0) AS usdc, COALESCE(SUM(gas_usd), 0) AS gas FROM sales",
  );
  const thinking = one<{ usd: number }>("SELECT COALESCE(SUM(usd), 0) AS usd FROM agent_costs WHERE kind = 'inference'");
  const gas = one<{ usd: number }>("SELECT COALESCE(SUM(usd), 0) AS usd FROM agent_costs WHERE kind = 'gas'");

  const cranks = one<{ n: number; usd: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(bonus_usd), 0) AS usd FROM cranks");

  const earned = deposits.value - deposits.credited;
  const spent = thinking.usd + gas.usd + cranks.usd;

  const recentSales = db.prepare("SELECT * FROM sales ORDER BY id DESC LIMIT 20").all();
  const recentRuns = (db.prepare("SELECT * FROM agent_runs ORDER BY id DESC LIMIT 10").all() as { decisions: string }[]).map(
    (r) => ({ ...r, decisions: JSON.parse(r.decisions) }),
  );

  return {
    leftoversBought: { count: deposits.n, valueUsd: deposits.value, creditedUsd: deposits.credited },
    heldForReturn: { count: held.n, valueUsd: held.value },
    aiServed: { requests: usage.n, costUsd: usage.cost },
    sales: { count: sales.n, usdcOut: sales.usdc, gasUsd: sales.gas },
    agent: {
      earnedUsd: earned,
      spentOnThinkingUsd: thinking.usd,
      spentOnGasUsd: gas.usd,
      givenBackInCranksUsd: cranks.usd,
      cranksTurned: cranks.n,
      netUsd: earned - spent,
    },
    recentSales,
    recentRuns,
  };
}
