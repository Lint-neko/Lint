# Uniswap API feedback

Lint uses the Uniswap API to decide what a wallet's leftover tokens are worth. Every token Lint
considers buying is quoted against USDC on its own chain, and the credit a user receives is what
Uniswap would pay, minus the swap fee and Lint's cut. A token with no route is refused. This file
records what worked and what got in the way, written while building it at ETHGlobal Agentic
Markets (December 2026).

Code that calls the API: [`src/lib/uniswap.ts`](src/lib/uniswap.ts) (the quote client),
[`src/lib/scan.ts`](src/lib/scan.ts) (`judge`, where quotes decide each verdict) and
[`src/lib/deposits.ts`](src/lib/deposits.ts) (deposits are credited at a fresh quote).

## What worked well

- **Tiny amounts quote fine.** We expected dust to fall below some minimum, but 0.001 USDT on
  Base quoted normally (0.000996 USDC out, 0.13% impact). That made the whole product possible.
- **`gasFeeUSD` in the quote** let us subtract the real cost of the sale without pricing gas
  ourselves.
- **`priceImpact`** gave us a clean "thin market" rule: Lint refuses anything over 5%. On a real
  wallet it refused BAT on Ethereum at 5.03%.
- **Quotes caught a bad reference price.** For RAI on Ethereum a price feed said $7.60 for the
  balance; Uniswap would pay $5.57. Pricing from the quote kept Lint from overpaying by 27%.
- **Clear no-route errors.** HTTP 404 with `NoRouteFoundError` and a readable `detail` made it easy
  to tell "nobody will buy this" apart from a temporary failure.
- **One API across five chains.** Ethereum, Base, Arbitrum, Optimism and Unichain all worked with
  the same request shape.

## What got in the way

- **A zero amount returns 404 `ResourceNotFound` ("No quotes available")** rather than a 400
  validation error. It reads like "no liquidity" when the request itself was wrong.
- **No batch quote endpoint.** A dust scan needs dozens of quotes at once (one wallet produced 35).
  At 6 requests a second per key that adds seconds to every scan; we had to build our own pacing.
  A multi-quote endpoint, or a higher read-only limit, would help.
- **Selling many tokens in one confirmation is not a documented pattern.** `/swap_5792` takes one
  quote, and composing several swaps through `/wallet/encode_7702` is left to the integrator.
  Sweeping leftovers is exactly the case where users want one click.
- **No way to list a wallet's LP positions.** `/lp/claim_fees` exists, but finding forgotten fees
  needs another data source first.
- **Supported chains differ between pages.** The OpenAPI spec's `ChainId` enum includes chain IDs
  (10143, 81457) that the Supported Chains page does not list.
