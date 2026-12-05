import { getDb } from "./db";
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
}

export type NewDeposit = Omit<DepositRow, "id" | "created_at">;

/** Records a deposit once. A second claim of the same transfer returns the existing row. */
export function recordDeposit(d: NewDeposit): DepositRow {
  const db = getDb();
  db.prepare(
    `INSERT OR IGNORE INTO deposits
       (chain, tx_hash, log_index, from_address, asset, symbol, decimals, amount_raw,
        price_usd, value_usd, cut, credit_usd, status, note, block_number)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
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
  );
  return db
    .prepare("SELECT * FROM deposits WHERE chain = ? AND tx_hash = ? AND log_index = ?")
    .get(d.chain, d.tx_hash.toLowerCase(), d.log_index) as unknown as DepositRow;
}

export function depositsFor(address: string): DepositRow[] {
  return getDb()
    .prepare("SELECT * FROM deposits WHERE from_address = ? ORDER BY id DESC")
    .all(address.toLowerCase()) as unknown as DepositRow[];
}

export interface Balance {
  creditUsd: number;
  spentUsd: number;
  balanceUsd: number;
}

export function balanceOf(address: string): Balance {
  const db = getDb();
  const a = address.toLowerCase();
  const credit = db
    .prepare("SELECT COALESCE(SUM(credit_usd), 0) AS v FROM deposits WHERE from_address = ? AND status = 'credited'")
    .get(a) as { v: number };
  const spent = db.prepare("SELECT COALESCE(SUM(cost_usd), 0) AS v FROM usage WHERE address = ?").get(a) as { v: number };
  return { creditUsd: credit.v, spentUsd: spent.v, balanceUsd: credit.v - spent.v };
}
