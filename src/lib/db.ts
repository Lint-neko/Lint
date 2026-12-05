import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS deposits (
  id            INTEGER PRIMARY KEY,
  chain         TEXT    NOT NULL,
  tx_hash       TEXT    NOT NULL,
  log_index     INTEGER NOT NULL,          -- -1 for a plain ETH send
  from_address  TEXT    NOT NULL,          -- lowercase
  asset         TEXT    NOT NULL,          -- 'native' or the token address, lowercase
  symbol        TEXT    NOT NULL,
  decimals      INTEGER NOT NULL,
  amount_raw    TEXT    NOT NULL,
  price_usd     REAL,
  value_usd     REAL,
  cut           REAL,
  credit_usd    REAL    NOT NULL DEFAULT 0,
  status        TEXT    NOT NULL,          -- 'credited' | 'held'
  note          TEXT,
  block_number  INTEGER NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (chain, tx_hash, log_index)
);
CREATE INDEX IF NOT EXISTS deposits_from ON deposits (from_address);

CREATE TABLE IF NOT EXISTS api_keys (
  id          INTEGER PRIMARY KEY,
  address     TEXT NOT NULL,               -- lowercase
  key_hash    TEXT NOT NULL UNIQUE,        -- sha256 of the key; the key itself is never stored
  key_hint    TEXT NOT NULL,               -- last 4 characters, for display
  challenge_hash TEXT UNIQUE,              -- the signed challenge, so a signature works once
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS api_keys_address ON api_keys (address);

CREATE TABLE IF NOT EXISTS usage (
  id                  INTEGER PRIMARY KEY,
  address             TEXT    NOT NULL,    -- lowercase
  key_id              INTEGER,
  model               TEXT    NOT NULL,
  input_tokens        INTEGER NOT NULL,
  output_tokens       INTEGER NOT NULL,
  cache_read_tokens   INTEGER NOT NULL DEFAULT 0,
  cache_write_tokens  INTEGER NOT NULL DEFAULT 0,
  cost_usd            REAL    NOT NULL,
  created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS usage_address ON usage (address);

-- The agent's own books: each run's decisions, each sale, and what the agent spent itself.
CREATE TABLE IF NOT EXISTS agent_runs (
  id            INTEGER PRIMARY KEY,
  chain         TEXT    NOT NULL,
  dry_run       INTEGER NOT NULL,
  decisions     TEXT    NOT NULL,          -- JSON list of { symbol, action, reason, ... }
  summary       TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sales (
  id                INTEGER PRIMARY KEY,
  run_id            INTEGER NOT NULL,
  chain             TEXT    NOT NULL,
  token             TEXT    NOT NULL,      -- lowercase
  symbol            TEXT    NOT NULL,
  amount_raw        TEXT    NOT NULL,
  usdc_out          REAL    NOT NULL,
  gas_usd           REAL    NOT NULL,
  tx_hash           TEXT    NOT NULL UNIQUE,
  approval_tx_hash  TEXT,
  route             TEXT,
  created_at        TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Free capsule cranks: every five credited leftovers earn one, which gives back part of Lint's cut.
CREATE TABLE IF NOT EXISTS cranks (
  id          INTEGER PRIMARY KEY,
  address     TEXT    NOT NULL,            -- lowercase
  number      INTEGER NOT NULL,            -- 0 for the first crank an address earns, 1 for the next...
  roll        INTEGER NOT NULL,            -- 0..99, from a cryptographic random source
  tier        TEXT    NOT NULL,
  share       REAL    NOT NULL,            -- share of the cut given back
  cut_usd     REAL    NOT NULL,            -- Lint's cut on the five leftovers behind this crank
  bonus_usd   REAL    NOT NULL,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (address, number)
);

-- Crumbs given to the student pool, and the fortune each giver drew.
CREATE TABLE IF NOT EXISTS offerings (
  id          INTEGER PRIMARY KEY,
  address     TEXT    NOT NULL,            -- the giver, lowercase
  chain       TEXT    NOT NULL,
  tx_hash     TEXT    NOT NULL,
  value_usd   REAL    NOT NULL,
  fortune     TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (chain, tx_hash)
);

CREATE TABLE IF NOT EXISTS agent_costs (
  id          INTEGER PRIMARY KEY,
  run_id      INTEGER,
  kind        TEXT    NOT NULL,            -- 'inference' (its own thinking) | 'gas'
  usd         REAL    NOT NULL,
  note        TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`;

/** The account that receives offerings: AI for students, paid for by crumbs. */
export const STUDENT_POOL = "pool:students";

/** Changes to tables that already exist in a ledger file. Each step checks before it runs. */
function migrate(db: DatabaseSync) {
  const columns = db.prepare("PRAGMA table_info(deposits)").all() as { name: string }[];
  if (!columns.some((c) => c.name === "beneficiary")) {
    // Who a deposit is credited to: normally the sender, or the student pool for an offering.
    db.exec("ALTER TABLE deposits ADD COLUMN beneficiary TEXT");
    db.exec("UPDATE deposits SET beneficiary = from_address WHERE beneficiary IS NULL");
  }
  db.exec("CREATE INDEX IF NOT EXISTS deposits_beneficiary ON deposits (beneficiary)");
}

const globalForDb = globalThis as unknown as { lintDb?: DatabaseSync };

/** One SQLite file holds Lint's ledger. LINT_DB_PATH overrides the default location. */
export function getDb(): DatabaseSync {
  if (globalForDb.lintDb) return globalForDb.lintDb;
  const file = process.env.LINT_DB_PATH || path.join(process.cwd(), "data", "lint.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  migrate(db);
  globalForDb.lintDb = db;
  return db;
}
