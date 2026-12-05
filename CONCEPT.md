# Lint

Lint turns the leftovers in your wallet into AI you can use.

Status: concept agreed on 5 December 2026. Nothing is built yet.
Event: ETHGlobal Agentic Markets. Targets: Uniswap "Build with Uniswap" and the finalist pool.

## The idea

Crypto wallets collect small balances nobody bothers to move: a little ETH stranded on a chain
you stopped using, a token left over from an old swap. Each is too small to be worth the clicks.
A leftover that is too small to be money is the right size to be compute: two dollars does
nothing in DeFi and buys hundreds of prompts on a small model.

Lint is an agent that buys those leftovers and pays you in AI usage. It keeps a small cut and
pays for its own thinking out of that. Its books are public.

## How it works: one machine

The interface is a single machine, modelled on Japanese recycling and ticket machines.

1. **Feed it.** Paste a wallet address. Lint inspects each leftover and either accepts it with a
   prompt count or rejects it with a reason (scam token, costs more in fees than it returns,
   nothing will buy it).
2. **Watch the counter.** As accepted items add up, the menu buttons you can now afford light up.
3. **Take a ticket.** Press a button and get a ticket: an API key with that balance, or a ticket
   for one concrete job. Tickets can be handed to a friend or to an agent.
4. **Free crank.** Every fifth accepted item earns a free capsule with a small bonus.
5. **Offering box.** Crumbs too small to sell go to a pool that funds AI for students, and you
   get a fortune about your wallet. Nobody leaves with nothing.

A gauge shows whether the agent is fed, sluggish or asleep, based on its public books.

## Approved improvements

1. **Lint buys, it does not help you sell.** You send tokens by plain transfer, with no
   approvals. Lint credits you at a quoted price, pools everyone's leftovers and sells them in
   bulk on Uniswap. It sets a discount per token and carries the risk until it sells.
2. **Agents are customers too.** An agent low on credits trades its own leftovers for more, with
   no human involved.
3. **A steady trickle.** A small share of every swap made through the Uniswap API goes to your
   prompt balance, using the API's fee field.
4. **The wallet attic.** The free scan tells the story of each leftover and explains why a
   fake-value scam token cannot be sold.
5. **Gift it.** Send leftovers to a shared key for students.

## Rules we set for ourselves

- **Never sell chance.** Every crank is a free bonus with published odds, paid from the agent's
  cut. No slot machine.
- **One machine, not five themes.** The recycling machine is the spine. Real quotes and real
  transactions stay visible under the theme.
- **Real, not simulated.** Real chains, real leftovers, real AI answers. Anything not working is
  described as not working.

## What we measured

On 5 December 2026 we sampled recent Ethereum senders with 20 to 3,000 transactions, which
screens out bots and new accounts. A leftover is a balance worth 5 cents to $25, excluding
stablecoins and wrapped ETH.

| What | Sample | Wallets with any | Typical find among those |
|---|---|---|---|
| Leftover tokens on Ethereum, Arbitrum, Optimism, Base | 63 wallets | 14% | $4.12 (median) |
| The same, on the low-fee chains only | 63 wallets | 5% | too few to report (3 wallets) |
| Small ETH stranded on seven low-fee chains | 47 wallets | 21% | $2.25 (median) |

An earlier Base-only sample of 36 wallets found no leftovers at all.

Limits of this measurement:
- The samples are small.
- Tokens are only those on Uniswap's default list with a reliable price.
- Polygon, BNB Chain, Solana, pool positions and scam tokens were not counted.
- We cannot tell forgotten money from money still in use.

To rerun: `python3 research/leftover_survey.py out.json 110` and
`python3 research/native_survey.py 120`. Both use public nodes, Uniswap's token list and
DefiLlama prices, need no keys, and print totals only, never addresses.

What it means for the design:
- About one experienced wallet in five has anything, and the find is a few dollars. The pitch
  says exactly that.
- Four scans in five find nothing, so the scan must be worth seeing when it is empty.
- Stranded ETH on low-fee chains is the most common leftover and the easiest to accept, so that
  path is built first.
- One-time finds earn the agent cents per user. The trickle and agent customers are how it
  earns over time.

## Building blocks checked

- **Uniswap API** (formerly Trading API): free with a key from the developer dashboard, 6
  requests per second. Covers 22 chains including Base, Arbitrum and Unichain, plus Base,
  Unichain and Ethereum Sepolia.
  - `/quote` returns the network fee in dollars (`gasFeeUSD`) and `priceImpact`, and accepts a
    `recipient`.
  - `/tokens` returns `safetyLevel`; `/swappable_tokens` returns `isSpam`.
  - `integratorFees` allows a cut of up to 5%.
  - `/swap_5792` and `/wallet/encode_7702` exist for batching.
  - `/lp/claim_fees` exists, but nothing lists a wallet's pool positions.
- **AI credits:** OpenRouter's programmatic crypto top-up is reported retired, so we run our own
  pay-per-request endpoint. That means holding a small prepaid balance per user and paying the
  model provider ourselves.
- **Prior art:** DustSweeper (users approve, outside bots buy at about a 10% discount), DustSwap
  on Base (sells each token for a 2% fee), Pangeon on Solana. None found that buys by plain
  transfer, pools, and pays in AI usage.
- **The field:** no other hackathon repo found doing this (code searches on 5 December).

## Not yet tested

- The smallest trade the Uniswap API will quote (it rejects amounts below an undocumented
  minimum).
- Combining many token sales in one wallet confirmation.
- Which model provider the endpoint will use, and its real price per prompt.

## Risks

- The agent's wallet holds pooled tokens until it sells, so it must stay small and be swept
  often.
- Prices can move between buying and selling. The per-token discount covers this.
- The agent must only quote tokens that pass a simulated sale, or it will be paid in junk.

## Prize requirements (from other teams' notes, not the official page)

- **Uniswap "Build with Uniswap":** $3,000 split 1,500 / 1,000 / 500. Needs a public repo, a
  `FEEDBACK.md` in the repo, the Uniswap developer feedback form linking to it, and a README
  that points to the exact code that calls Uniswap.
- **Finalists:** top 10 teams. Needs a project started from scratch, incremental commits, a
  deployed site anyone can try, and a 2 to 4 minute video.
- **Deadline:** reported as Sunday 6 December, 12:00 ET (22:30 IST). Confirm on the hacker
  dashboard.

## Build order

1. Scan with verdicts, stranded ETH first, then tokens.
2. Buying flow: detect the transfer, credit prompts.
3. Ticket, API key and the pay-per-request endpoint.
4. The agent's bulk sale through the Uniswap API, and its public books.
5. The machine interface.
6. Free crank, offering box with fortune, and the gauge.
7. If time allows: the agent-customer call.
8. Described in the pitch as next: the trickle, attic stories, gifting.
