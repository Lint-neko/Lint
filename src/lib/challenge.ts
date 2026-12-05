/** The exact text a giver signs to put a transaction's transfers in the offering box. */
export function offeringText(chain: string, txHash: string): string {
  return `Lint: give the transfers in ${txHash.toLowerCase()} on ${chain} to the student pool`;
}

/** The exact text a wallet signs to get a key. Shared by the page and the server. */
export function challengeText(address: string, issuedAt: string): string {
  return `Lint: issue an API key for ${address}\nIssued at: ${issuedAt}`;
}
