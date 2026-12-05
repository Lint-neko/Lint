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

CREATE TABLE IF NOT EXISTS agent_costs (
  id          INTEGER PRIMARY KEY,
  run_id      INTEGER,
  kind        TEXT    NOT NULL,            -- 'inference' (its own thinking) | 'gas'
  usd         REAL    NOT NULL,
  note        TEXT,
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
`;

const globalForDb = globalThis as unknown as { lintDb?: DatabaseSync };

/** One SQLite file holds Lint's ledger. LINT_DB_PATH overrides the default location. */
export function getDb(): DatabaseSync {
  if (globalForDb.lintDb) return globalForDb.lintDb;
  const file = process.env.LINT_DB_PATH || path.join(process.cwd(), "data", "lint.db");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  globalForDb.lintDb = db;
  return db;
}
