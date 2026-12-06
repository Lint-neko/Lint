import { createHash, randomBytes } from "node:crypto";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { CHAINS, getClient } from "./chains";
import { challengeText } from "./challenge";
import { exec, queryOne } from "./db";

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

  const challengeHash = sha256(`${message}\n${signature}`);
  const key = KEY_PREFIX + randomBytes(24).toString("base64url");
  const hint = key.slice(-4);
  // challenge_hash is UNIQUE, so the insert itself refuses a signature used before, even when
  // two requests with the same signature arrive at once.
  const inserted = await exec(
    "INSERT OR IGNORE INTO api_keys (address, key_hash, key_hint, challenge_hash) VALUES (?, ?, ?, ?)",
    [address.toLowerCase(), sha256(key), hint, challengeHash],
  );
  if (inserted.rowsAffected === 0) throw new KeyError("That signature was already used. Sign again for a new key.");
  return { key, hint };
}

/**
 * Issues a key for an account that has no wallet to sign with, such as the student pool. Only the
 * operator can call this (see the pool key route).
 */
export async function issueOperatorKey(account: string): Promise<{ key: string; hint: string }> {
  const key = KEY_PREFIX + randomBytes(24).toString("base64url");
  const hint = key.slice(-4);
  await exec("INSERT INTO api_keys (address, key_hash, key_hint) VALUES (?, ?, ?)", [account.toLowerCase(), sha256(key), hint]);
  return { key, hint };
}

/** Finds the account behind a key, or null if the key is unknown or revoked. */
export async function lookupKey(key: string): Promise<{ id: number; address: string } | null> {
  if (!key.startsWith(KEY_PREFIX)) return null;
  const row = await queryOne<{ id: number; address: string }>(
    "SELECT id, address FROM api_keys WHERE key_hash = ? AND revoked_at IS NULL",
    [sha256(key)],
  );
  return row ?? null;
}
