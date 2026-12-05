import { createHash, randomBytes } from "node:crypto";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { CHAINS, getClient } from "./chains";
import { challengeText } from "./challenge";
import { getDb } from "./db";

const KEY_PREFIX = "lint_";
const CHALLENGE_MAX_AGE_MS = 10 * 60 * 1000;

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export class KeyError extends Error {}

/**
 * Checks that the signer owns the address. Works for ordinary wallets and for smart wallets
 * (ERC-1271 / ERC-6492), which are checked on each chain until one accepts the signature.
 */
async function verifyOwnership(address: Address, message: string, signature: Hex): Promise<boolean> {
  for (const info of CHAINS) {
    const ok = await getClient(info.key)
      .verifyMessage({ address, message, signature })
      .catch(() => false);
    if (ok) return true;
  }
  return false;
}

export async function issueKey(rawAddress: string, issuedAt: string, signature: string): Promise<{ key: string; hint: string }> {
  if (!isAddress(rawAddress)) throw new KeyError("Not a wallet address.");
  if (!/^0x[0-9a-fA-F]+$/.test(signature)) throw new KeyError("Not a signature.");
  const address = getAddress(rawAddress);
  const issued = Date.parse(issuedAt);
  if (Number.isNaN(issued) || Math.abs(Date.now() - issued) > CHALLENGE_MAX_AGE_MS) {
    throw new KeyError("That signature has expired. Sign again.");
  }

  const message = challengeText(address, issuedAt);
  if (!(await verifyOwnership(address, message, signature as Hex))) {
    throw new KeyError("The signature does not match that address.");
  }

  const db = getDb();
  const challengeHash = sha256(`${message}\n${signature}`);
  const used = db.prepare("SELECT 1 FROM api_keys WHERE challenge_hash = ?").get(challengeHash);
  if (used) throw new KeyError("That signature was already used. Sign again for a new key.");

  const key = KEY_PREFIX + randomBytes(24).toString("base64url");
  const hint = key.slice(-4);
  db.prepare("INSERT INTO api_keys (address, key_hash, key_hint, challenge_hash) VALUES (?, ?, ?, ?)").run(
    address.toLowerCase(),
    sha256(key),
    hint,
    challengeHash,
  );
  return { key, hint };
}

/**
 * Issues a key for an account that has no wallet to sign with, such as the student pool. Only the
 * operator can call this (see the pool key route).
 */
export function issueOperatorKey(account: string): { key: string; hint: string } {
  const key = KEY_PREFIX + randomBytes(24).toString("base64url");
  const hint = key.slice(-4);
  getDb().prepare("INSERT INTO api_keys (address, key_hash, key_hint) VALUES (?, ?, ?)").run(account.toLowerCase(), sha256(key), hint);
  return { key, hint };
}

/** Finds the account behind a key, or null if the key is unknown or revoked. */
export function lookupKey(key: string): { id: number; address: string } | null {
  if (!key.startsWith(KEY_PREFIX)) return null;
  const row = getDb()
    .prepare("SELECT id, address FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL")
    .get(sha256(key)) as { id: number; address: string } | undefined;
  return row ?? null;
}
