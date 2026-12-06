import { exec, queryOne, query } from "./db";
import type { ChainKey } from "./chains";

export interface DepositRow {
  id: number;
  chain: ChainKey;
  tx_hash: string;
  log_index: number;
  from_address: string;
  asset: string;
  symbol: string;
  decimals: number;
  amount_raw: string;
  price_usd: number | null;
  value_usd: number | null;
  cut: number | null;
  credit_usd: number;
  status: "credited" | "held";
  note: string | null;
  block_number: number;
  created_at: string;
  /** Who is credited: the sender, or the student pool for an offering. */
  beneficiary: string;
}

export type NewDeposit = Omit<DepositRow, "id" | "created_at" | "beneficiary"> & { beneficiary?: string };

/**
 * Records a deposit once. A second claim of the same transfer returns the existing row.
 * The credit goes to `beneficiary`: the sender, unless the deposit is an offering to the student pool.
 */
export async function recordDeposit(d: NewDeposit): Promise<DepositRow> {
  await exec(
    `INSERT OR IGNORE INTO deposits
       (chain, tx_hash, log_index, from_address, asset, symbol, decimals, amount_raw,
        price_usd, value_usd, cut, credit_usd, status, note, block_number, beneficiary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      d.chain,
      d.tx_hash.toLowerCase(),
      d.log_index,
      d.from_address.toLowerCase(),
      d.asset.toLowerCase(),
      d.symbol,
      d.decimals,
      d.amount_raw,
      d.price_usd,
      d.value_usd,
      d.cut,
      d.credit_usd,
      d.status,
      d.note,
      d.block_number,
      (d.beneficiary ?? d.from_address).toLowerCase(),
    ],
  );
  return (await queryOne<DepositRow>("SELECT * FROM deposits WHERE chain = ? AND tx_hash = ? AND log_index = ?", [
    d.chain,
    d.tx_hash.toLowerCase(),
    d.log_index,
  ]))!;
}

export function depositsFor(address: string): Promise<DepositRow[]> {
  return query<DepositRow>("SELECT * FROM deposits WHERE from_address = ? ORDER BY id DESC", [address.toLowerCase()]);
}

export interface Balance {
  creditUsd: number;
  bonusUsd: number;
  spentUsd: number;
  balanceUsd: number;
}

/** Credits from deposits plus crank bonuses, minus metered AI usage. */
export async function balanceOf(address: string): Promise<Balance> {
  const a = address.toLowerCase();
  const [credit, bonus, spent] = await Promise.all([
    queryOne<{ v: number }>("SELECT COALESCE(SUM(credit_usd), 0) AS v FROM deposits WHERE beneficiary = ? AND status = 'credited'", [a]),
    queryOne<{ v: number }>("SELECT COALESCE(SUM(bonus_usd), 0) AS v FROM cranks WHERE address = ?", [a]),
    queryOne<{ v: number }>("SELECT COALESCE(SUM(cost_usd), 0) AS v FROM usage WHERE address = ?", [a]),
  ]);
  const c = credit?.v ?? 0;
  const b = bonus?.v ?? 0;
  const s = spent?.v ?? 0;
  return { creditUsd: c, bonusUsd: b, spentUsd: s, balanceUsd: c + b - s };
}
