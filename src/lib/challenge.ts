/** The exact text a wallet signs to get a key. Shared by the page and the server. */
export function challengeText(address: string, issuedAt: string): string {
  return `Lint: issue an API key for ${address}\nIssued at: ${issuedAt}`;
}
