import { getAddress, isAddress, type Address } from "viem";

/** Lint's own wallet, the same address on every chain. Null until configured. */
export function depositAddress(): Address | null {
  const value = process.env.LINT_DEPOSIT_ADDRESS;
  return value && isAddress(value) ? getAddress(value) : null;
}
