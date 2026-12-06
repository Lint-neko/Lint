import { STUDENT_POOL, query, queryOne } from "./db";
import { balanceOf } from "./ledger";

/**
 * Lint's public books. What the agent earns is its cut: the gap between what leftovers were worth
 * and what it credited for them. What it spends is its own gas and its own thinking.
 */
export async function books() {
  // Each total is one query; they run at once, since the ledger may be across a network.
  const one = async <T>(sql: string, args: (string | number)[] = []) => (await queryOne<T>(sql, args))!;

  const [deposits, offerings, pool, recentFortunes, held, usage, sales, thinking, gas, cranks, recentSales, runs] =
    await Promise.all([
      // Lint's own purchases; offerings to the student pool are counted separately.
      one<{ n: number; value: number; credited: number }>(
        `SELECT COUNT(*) AS n, COALESCE(SUM(value_usd), 0) AS value, COALESCE(SUM(credit_usd), 0) AS credited
         FROM deposits WHERE status = 'credited' AND beneficiary != ?`,
        [STUDENT_POOL],
      ),
      one<{ n: number; givers: number; value: number }>(
        "SELECT COUNT(*) AS n, COUNT(DISTINCT address) AS givers, COALESCE(SUM(value_usd), 0) AS value FROM offerings",
      ),
      balanceOf(STUDENT_POOL),
      query<{ fortune: string; created_at: string }>(
        "SELECT fortune, created_at FROM offerings WHERE fortune IS NOT NULL ORDER BY id DESC LIMIT 3",
      ),
      one<{ n: number; value: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(value_usd), 0) AS value FROM deposits WHERE status = 'held'"),
      one<{ n: number; cost: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(cost_usd), 0) AS cost FROM usage"),
      one<{ n: number; usdc: number; gas: number }>(
        "SELECT COUNT(*) AS n, COALESCE(SUM(usdc_out), 0) AS usdc, COALESCE(SUM(gas_usd), 0) AS gas FROM sales",
      ),
      one<{ usd: number }>("SELECT COALESCE(SUM(usd), 0) AS usd FROM agent_costs WHERE kind = 'inference'"),
      one<{ usd: number }>("SELECT COALESCE(SUM(usd), 0) AS usd FROM agent_costs WHERE kind = 'gas'"),
      one<{ n: number; usd: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(bonus_usd), 0) AS usd FROM cranks"),
      query<Record<string, unknown>>("SELECT * FROM sales ORDER BY id DESC LIMIT 20"),
      query<{ decisions: string }>("SELECT * FROM agent_runs ORDER BY id DESC LIMIT 10"),
    ]);

  const earned = deposits.value - deposits.credited;
  const spent = thinking.usd + gas.usd + cranks.usd;
  const recentRuns = runs.map((r) => ({ ...r, decisions: JSON.parse(r.decisions) }));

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
    studentPool: {
      offerings: offerings.n,
      givers: offerings.givers,
      givenUsd: offerings.value,
      spentUsd: pool.spentUsd,
      balanceUsd: pool.balanceUsd,
    },
    recentFortunes,
    recentSales,
    recentRuns,
  };
}
