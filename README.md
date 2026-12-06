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

## How Lint uses Uniswap

Uniswap prices every leftover, and it's also where the agent sells them.

| What | Where | Uniswap API |
| --- | --- | --- |
| Value each token during a scan, refuse tokens with no route or over 5% impact | [`src/lib/scan.ts`](src/lib/scan.ts) `judge` | `POST /quote` |
| Quote client: pacing under 6 requests a second, caching, no-route vs unavailable | [`src/lib/uniswap.ts`](src/lib/uniswap.ts) `quoteSale` | `POST /quote` |
| Credit deposits at a fresh quote, hold tokens with no route | [`src/lib/deposits.ts`](src/lib/deposits.ts) `claimDeposit` | `POST /quote` |
| The agent's sale: approve, quote, sign the Permit2 permit, build and send the swap | [`src/lib/agent/trade.ts`](src/lib/agent/trade.ts) `sellForUsdc` | `POST /check_approval`, `/quote`, `/swap` |
| The agent's decisions and guardrails | [`src/lib/agent/run.ts`](src/lib/agent/run.ts) `runAgent` | via the above |

What worked and what got in the way is in [`FEEDBACK.md`](FEEDBACK.md).

## What we measured

Before building, we checked whether leftovers are real
([`research/`](research)). In small samples of experienced wallets on 5 December 2026:

- 14% held at least one leftover token (worth 5 cents to $25), typically about $4.
- 21% had small ETH stranded on a low-fee chain, typically about $2.

So roughly one wallet in five has a few forgotten dollars. That's the honest number, and it's why
the machine tries to be worth a look even when a scan comes up empty.

## Run it

Requirements: Node 24 and pnpm.

```bash
pnpm install
cp .env.example .env.local   # then fill it in
pnpm dev                     # http://localhost:3000
```

Settings, all in `.env.local`:

| Variable | What it is |
| --- | --- |
| `LINT_DEPOSIT_ADDRESS`, `LINT_PRIVATE_KEY` | Lint's own wallet. Leftovers are sent here, and the agent signs its sales with this key. |
| `UNISWAP_API_KEY` | From the Uniswap developer dashboard. Quotes and swaps. |
| `GROQ_API_KEY` | Lint's Groq key. Users' requests are forwarded with it. |
| `LINT_AGENT_TOKEN` | Operator token for running the agent and issuing the student pool's key. |
| `RPC_ETHEREUM`, `RPC_BASE`, ... | Your own RPC URLs. Optional; public nodes are the fallback. |
| `LINT_DB_PATH` | Where the local SQLite ledger lives. Defaults to `./data/lint.db`. |
| `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` | A Turso database for the ledger, for hosts without a lasting disk. `LINT_DB_URL` and `LINT_DB_TOKEN` work too. |
| `LINT_MODEL` | Model used to count prompts: `openai/gpt-oss-120b` (default) or `openai/gpt-oss-20b`. |

Locally the ledger is a SQLite file. On Vercel, where each request gets a fresh disk, it lives in Turso, which speaks the same SQL; Vercel's Turso integration fills in both variables. Lint refuses to start on Vercel without one, so balances can't silently vanish.

Run the agent once (a dry run by default; send `"dryRun": false` to sell):

```bash
curl -X POST http://localhost:3000/api/agent/run \
  -H "authorization: Bearer $LINT_AGENT_TOKEN" \
  -H "content-type: application/json" \
  -d '{"chain":"base","dryRun":true}'
```

## API

| Endpoint | What it does |
| --- | --- |
| `GET /api/scan?address=` | Verdicts for every balance of an address or ENS name |
| `POST /api/deposits` | Claim a transaction: `{ chain, txHash }` |
| `GET /api/account?address=` | Balance, spend and deposit history |
| `POST /api/keys` | Get an API key by signing: `{ address, issuedAt, signature }` |
| `POST /v1/chat/completions` | OpenAI-compatible chat on Groq, billed per answer |
| `GET /api/books` | The agent's public books |
| `GET`, `POST /api/crank` | Free cranks earned, and turning one |
| `POST /api/offerings` | Give crumbs to the student pool: `{ chain, txHash, signature }` |
| `POST /api/agent/run` | Run the agent on one chain (operator token) |
| `POST /api/pool/key` | Issue a key that spends the student pool (operator token) |

## How it was tested

- We scanned real wallets on all five chains against live Uniswap quotes.
- We claimed real Base transactions as deposits: a USDC transfer, an ETH send, and an AERO
  transfer priced by a live quote. A transfer over the $50 limit was held, and claiming the same
  one twice never double-counted.
- Feeding, the agent's sales, offerings and the self-funding agent ran end to end on a local fork
  of Base (anvil), using real tokens moved out of a public wallet, so no real money changed hands.
  On the fork the agent sold USDT and AERO for 6.75 and 0.876 USDC and held onto a pile worth $0.18.
- Groq calls, streamed and not, came out at exactly the list price.
- The crank needs five credited leftovers, so we tested it on a throwaway ledger topped up with
  marked test deposits: the odds, the payout, and a refused second turn.

Not done yet: the first sale on mainnet with real funds.

## Built with

Next.js 16, viem, Node's built-in SQLite, the Uniswap API, Groq (GPT-OSS), DefiLlama prices and
Foundry's anvil for testing. Japanese text uses DotGothic16 and Yuji Syuku.
