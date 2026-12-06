# Lint リント

**Lint turns the leftovers in your wallet into AI you can use.**

残り物には福がある: there's luck in leftovers.

Crypto wallets collect small balances nobody bothers to move: a little ETH stranded on a chain
you stopped using, a token left over from an old swap. Each one is too small to be worth the
clicks. But a leftover that is too small to be money is the right size to be compute. Two
dollars does nothing in DeFi and buys thousands of AI prompts.

Lint is an agent that buys those leftovers and pays you in AI. It keeps a small cut, pays for its
own gas and its own thinking out of it, and publishes its books.

Built for ETHGlobal Agentic Markets, December 2026.

**Live:** [lint-leftovers.vercel.app](https://lint-leftovers.vercel.app). It runs on mainnet with
real money, so send small amounts.

## How it works

The site is one machine, styled after Japanese vending, ticket and gacha machines.

1. **Scan (読む).** Paste an address or ENS name. Lint reads ETH and every token on Uniswap's
   default list across Ethereum, Base, Arbitrum, Optimism and Unichain. Each balance gets a verdict
   with a reason: accepted, stuck (no ETH to pay the fee), no buyer, not worth moving, a crumb, no
   price, or money in use. Tokens are priced at what the Uniswap API would actually pay for them,
   minus the swap fee and Lint's cut. That matters: a price feed put one wallet's RAI at $7.60, and
   Uniswap would have paid $5.57.
2. **Feed (入れる).** The page sends the accepted leftovers from your wallet to Lint, one batch per
   chain where the wallet supports it. Lint reads each transaction on-chain and credits only what
   really arrived, quoted again on Uniswap at that moment.
3. **Ticket (受け取る).** Sign one message to prove the wallet is yours and get an API key. It works
   with any tool that takes an OpenAI-compatible base URL. Each answer is charged from your balance
   at Groq's list price, from the tokens Groq reports.

Behind the counter:

- **The agent sells what it collects.** For each token it holds, the agent gets a Uniswap quote
  and applies hard rules: worth at least $0.50 after the swap fee, fee under 10% of the proceeds,
  price impact under 3%. A Groq model reviews what the rules allow and may hold any sale back, but
  can never approve one the rules block. The rest are sold for USDC through the Uniswap API.
- **Public books (大福帳).** What Lint bought and credited, the AI it served, every sale, and the
  agent's own account: its cut against its gas, its thinking and the bonuses it gave back. A
  maneki-neko shows the result: it beckons when the agent pays its own way, worries when it
  doesn't, and naps before the first leftovers.
- **Free capsule crank (ガチャ).** Every five leftovers credited to you earn one crank, which gives
  back part of the cut Lint kept on them: 10%, 25%, 50% or all of it, at published odds. Cranks
  are earned, never sold.
- **Offering box (賽銭箱).** Crumbs too small to credit but cheap to move can be given to a student
  pool at no cut. The giver signs the gift and the agent writes them an omikuji fortune.
- **Agents as customers.** When a balance runs out, the API answers 402 with refill steps an agent
  can follow on its own. [`examples/self-funding-agent.ts`](examples/self-funding-agent.ts) gets a
  key by signing, hits the 402, sells leftovers from its own wallet, and finishes its task.
