import { randomInt } from "node:crypto";
import { getDb } from "./db";

/** One free crank for every this many leftovers credited to you. Cranks are never sold. */
export const CRANK_EVERY = 5;

/**
 * What a crank can give back: a share of the cut Lint took on the five leftovers behind it.
 * The chances add up to 100 and are published on the page.
 */
export const CRANK_TIERS = [
  { tier: "Small luck", share: 0.1, chance: 50 },
  { tier: "Middle luck", share: 0.25, chance: 30 },
  { tier: "Great luck", share: 0.5, chance: 15 },
  { tier: "Jackpot", share: 1, chance: 5 },
] as const;

export class CrankError extends Error {}

export interface CrankRow {
  number: number;
  roll: number;
  tier: string;
  share: number;
  cut_usd: number;
  bonus_usd: number;
  created_at: string;
}

function tierFor(roll: number) {
  let upTo = 0;
  for (const t of CRANK_TIERS) {
    upTo += t.chance;
    if (roll < upTo) return t;
  }
  return CRANK_TIERS[0];
}

/** The address's own credited leftovers, oldest first. Offerings to the student pool don't count. */
function ownCredits(address: string) {
  return getDb()
    .prepare(
      `SELECT value_usd, credit_usd FROM deposits
       WHERE from_address = ? AND beneficiary = ? AND status = 'credited'
       ORDER BY id`,
    )
    .all(address, address) as { value_usd: number; credit_usd: number }[];
}

export function crankStatus(rawAddress: string) {
  const address = rawAddress.toLowerCase();
  const credited = ownCredits(address).length;
  const turned = getDb()
    .prepare("SELECT number, roll, tier, share, cut_usd, bonus_usd, created_at FROM cranks WHERE address = ? ORDER BY number DESC")
    .all(address) as unknown as CrankRow[];
  const earned = Math.floor(credited / CRANK_EVERY);
  return {
    available: Math.max(0, earned - turned.length),
    earned,
    untilNext: CRANK_EVERY - (credited % CRANK_EVERY),
    recent: turned.slice(0, 5),
  };
}

/** Turns the address's next earned crank. The bonus is booked as the agent's own expense. */
export function turnCrank(rawAddress: string): CrankRow {
  const address = rawAddress.toLowerCase();
  const credits = ownCredits(address);
  const db = getDb();
  const { n } = db.prepare("SELECT COUNT(*) AS n FROM cranks WHERE address = ?").get(address) as { n: number };
  if (n >= Math.floor(credits.length / CRANK_EVERY)) {
    throw new CrankError(`No free crank yet. One comes with every ${CRANK_EVERY} leftovers Lint credits to you.`);
  }

  // Crank n covers leftovers 5n to 5n+4: it can give back part of what Lint kept on those.
  const batch = credits.slice(n * CRANK_EVERY, (n + 1) * CRANK_EVERY);
  const cut = batch.reduce((sum, d) => sum + Math.max(0, d.value_usd - d.credit_usd), 0);
  const roll = randomInt(100);
  const t = tierFor(roll);
  const bonus = cut * t.share;
  try {
    db.prepare("INSERT INTO cranks (address, number, roll, tier, share, cut_usd, bonus_usd) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
      address,
      n,
      roll,
      t.tier,
      t.share,
      cut,
      bonus,
    );
  } catch {
    throw new CrankError("That crank was just turned. Try again.");
  }
  return db.prepare("SELECT number, roll, tier, share, cut_usd, bonus_usd, created_at FROM cranks WHERE address = ? AND number = ?").get(
    address,
    n,
  ) as unknown as CrankRow;
}
