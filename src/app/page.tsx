import { CRANK_EVERY, CRANK_TIERS } from "@/lib/crank";
import { MODELS, POLICY, activeModel, usdPerPrompt } from "@/lib/policy";
import { Noren, Omikuji } from "./decor";
import { count } from "./format";
import { LiveBooks } from "./live-books";
import { Neko } from "./neko";
import { Petals } from "./petals";

const REPO = "https://github.com/Lint-neko/Lint";

// From research/: small samples of recent Ethereum senders with 20 to 3,000 transactions, 2026-12-05.
const SURVEY = {
  tokenShare: 14,
  tokenMedianUsd: 4.12,
  tokenWallets: 63,
  ethShare: 21,
  ethMedianUsd: 2.25,
  ethWallets: 47,
};

const REFUSALS = [
  { jp: "立往生", en: "Stuck", why: "There is no gas on that chain to move it, or a test transfer fails." },
  { jp: "買い手なし", en: "No buyer", why: `Uniswap has no route, or selling would move the price more than ${POLICY.maxPriceImpactPct}%.` },
  { jp: "手数料負け", en: "Not worth it", why: `Moving it would cost more than ${POLICY.maxFeeShare * 100}% of what it is worth.` },
  { jp: "価格不明", en: "No price", why: "No reliable market price, so Lint won't guess one." },
  { jp: "使用中", en: "In use", why: `Over $${POLICY.maxLeftoverUsd}: that is money you use, not a leftover.` },
  { jp: "端数", en: "Crumb", why: `Under $${POLICY.minItemUsd.toFixed(2)}. If it's cheap to move, it can go in the offering box.` },
];

const REFILL_EXAMPLE = `HTTP/1.1 402 Payment Required

{
  "error": {
    "type": "insufficient_quota",
    "message": "Your Lint balance is empty. Feed it more leftovers."
  },
  "lint": {
    "refill": {
      "depositAddress": "0xb945…C2aC",
      "scan": "https://…/api/scan?address=0xYourAgent",
      "claim": { "method": "POST", "url": "https://…/api/deposits" },
      "steps": [
        "GET the scan URL…",
        "Send each accepted item to depositAddress…",
        "POST each transaction hash to the claim URL…",
        "Retry the request."
      ]
    }
  }
}`;

export default function Landing() {
  const model = activeModel();
  const perPrompt = usdPerPrompt(model);
  const medianPrompts = Math.floor(SURVEY.tokenMedianUsd / perPrompt);
  const odds = CRANK_TIERS.map((t) => `${t.chance}%`).join(" / ");

  return (
    <main className="lp">
      <Petals />

      <header className="lp-top">
        <a href="/" className="lp-mark">
          LINT <span lang="ja">リント</span>
        </a>
        <nav className="lp-nav" aria-label="Main">
          <a href="#how">How it works</a>
          <a href="#agents">For agents</a>
          <a href={REPO}>Code</a>
          <a href="/shop" className="lp-nav-cta">
            Open the machine
          </a>
        </nav>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-copy">
          <p className="lp-kicker">
            <span lang="ja">残り物には福がある</span> There&apos;s luck in leftovers.
          </p>
          <h1>
            Leftovers in.
            <br />
            AI out.
          </h1>
          <p className="lp-lede">
            Lint buys the small balances stranded in your wallet, like the $3 of a token you stopped using or the gas left
            on an L2, and pays you in AI you can call from code.
          </p>
          <form className="lp-slot" action="/shop" method="get">
            <label htmlFor="lp-address" className="lp-slot-label">
              <span lang="ja">投入口</span> Your wallet address or ENS name
            </label>
            <div className="lp-slot-row">
              <input id="lp-address" name="address" placeholder="0x… or name.eth" spellCheck={false} autoComplete="off" required />
              <button type="submit">Scan for free</button>
            </div>
            <p className="lp-small">Scanning signs nothing and moves nothing.</p>
          </form>
        </div>

        <div className="lp-hero-art" aria-hidden="true">
          <div className="lp-sign">
            <span lang="ja">いらっしゃいませ</span>
          </div>
          <Noren />
          <div className="lp-cushion">
            <Neko mood="fed" size={230} />
          </div>
          <div className="lp-vertical" lang="ja">
            残り物買取中
          </div>
        </div>
      </section>

      <section className="lp-numbers" aria-labelledby="why">
        <h2 id="why" className="lp-h2">
          <span lang="ja">なぜ</span> Why leftovers
        </h2>
        <div className="lp-stats">
          <figure>
            <strong>{SURVEY.tokenShare}%</strong>
            <figcaption>
              of wallets we checked held a leftover token. The middle one was worth <b>${SURVEY.tokenMedianUsd}</b>.
            </figcaption>
          </figure>
          <figure>
            <strong>{SURVEY.ethShare}%</strong>
            <figcaption>
              had a little ETH stranded on low-fee chains. The middle amount was <b>${SURVEY.ethMedianUsd}</b>.
            </figcaption>
          </figure>
          <figure className="lp-stat-wide">
            <strong>≈{count(medianPrompts)}</strong>
            <figcaption>
              prompts on {MODELS[model].label} for that ${SURVEY.tokenMedianUsd}, before the swap fee and Lint&apos;s cut. Too
              small to be money. The right size to be compute.
            </figcaption>
          </figure>
        </div>
        <p className="lp-small lp-source">
          Measured on 5 December 2026 across Ethereum, Base, Arbitrum and Optimism: {SURVEY.tokenWallets} wallets for tokens,{" "}
          {SURVEY.ethWallets} for ETH, all recent senders with 20 to 3,000 transactions. Small samples; the scripts are in{" "}
          <a href={`${REPO}/tree/main/research`}>research/</a>.
        </p>
      </section>

      <section className="lp-how" id="how" aria-labelledby="how-h">
        <h2 id="how-h" className="lp-h2">
          <span lang="ja">使い方</span> How it works
        </h2>
        <ol className="lp-steps">
          <li>
            <span className="lp-step-num" lang="ja">
              壱
            </span>
            <h3>Scan</h3>
            <p>
              Paste an address or ENS name. Lint checks Ethereum, Base, Arbitrum, Optimism and Unichain and gives every
              balance a verdict, with a live Uniswap quote for each token it would take.
            </p>
          </li>
          <li>
            <span className="lp-step-num" lang="ja">
              弐
            </span>
            <h3>Feed</h3>
            <p>
              Send what it accepts with plain transfers, no approvals. Lint credits the quote minus the swap fee and its cut:{" "}
              {POLICY.cut.lowRisk * 100}% on ETH and stablecoins, {POLICY.cut.other * 100}% on everything else. Its agent pools
              what it buys and sells it on Uniswap.
            </p>
          </li>
          <li>
            <span className="lp-step-num" lang="ja">
              参
            </span>
            <h3>Use</h3>
            <p>
              Sign once for a key to an OpenAI-compatible endpoint on Groq. Each answer is billed at Groq&apos;s list price,
              from the token counts Groq reports.
            </p>
          </li>
        </ol>
      </section>

      <section className="lp-refuse" aria-labelledby="refuse-h">
        <div className="lp-refuse-head">
          <h2 id="refuse-h" className="lp-h2">
            <span lang="ja">お断り</span> What Lint turns down
          </h2>
          <p>
            A recycling machine that takes everything is a bin. Lint stamps each balance it won&apos;t take and tells you
            why.
          </p>
        </div>
        <ul className="lp-seals">
          {REFUSALS.map((r) => (
            <li key={r.en}>
              <span className="lp-seal" lang="ja">
                {r.jp}
              </span>
              <span>
                <b>{r.en}.</b> {r.why}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="lp-parts" aria-labelledby="parts-h">
        <h2 id="parts-h" className="lp-h2">
          <span lang="ja">機械の部品</span> Parts of the machine
        </h2>
        <div className="lp-cards">
          <article className="lp-card lp-card-ticket">
            <span className="lp-card-jp" lang="ja">
              食券
            </span>
            <h3>The ticket</h3>
            <p>Your API key, printed once you sign. It works with any OpenAI client: change the base URL and go.</p>
          </article>
          <article className="lp-card lp-card-gacha">
            <span className="lp-card-jp" lang="ja">
              ガチャ
            </span>
            <h3>A free crank</h3>
            <p>
              Every {CRANK_EVERY} leftovers earn one turn, which gives back 10% to 100% of Lint&apos;s cut on them. The odds are
              published ({odds}). Turns are never sold.
            </p>
          </article>
          <article className="lp-card lp-card-box">
            <span className="lp-card-jp" lang="ja">
              賽銭箱
            </span>
            <h3>The offering box</h3>
            <p>
              Crumbs too small to credit can go to a pool that buys AI for students. Lint takes no cut, and you get a
              fortune.
            </p>
          </article>
          <article className="lp-card lp-card-books">
            <span className="lp-card-jp" lang="ja">
              大福帳
            </span>
            <h3>The agent&apos;s books</h3>
            <p>
              Public: what the agent earned from its cut, and what it spent on gas, on its own thinking and on cranks.
            </p>
          </article>
        </div>
        <div className="lp-fortune">
          <Omikuji
            small
            caption="An example fortune"
            text={"大吉 Great luck\nWhat you thought was dust was a seed.\nSomeone studies tonight because of it."}
          />
        </div>
      </section>

      <section className="lp-agents" id="agents" aria-labelledby="agents-h">
        <div className="lp-agents-copy">
          <h2 id="agents-h" className="lp-h2">
            <span lang="ja">お客様はエージェント</span> Agents are customers too
          </h2>
          <p>
            An agent with a wallet can pay its own way. When its balance runs out, the chat endpoint answers with a 402 and
            the steps to refill: scan, send, claim, retry. No human has to top it up.
          </p>
          <p>
            <a href={`${REPO}/blob/main/examples/self-funding-agent.ts`}>examples/self-funding-agent.ts</a> runs out of credit
            mid-task, sells its own leftovers to Lint and finishes the job.
          </p>
        </div>
        <pre className="lp-code" aria-label="Example 402 response">
          <code>{REFILL_EXAMPLE}</code>
        </pre>
      </section>

      <LiveBooks />

      <section className="lp-final">
        <h2>
          <span lang="ja">どうぞ</span> Go on, check your pockets.
        </h2>
        <a href="/shop" className="lp-big-cta">
          Open the machine
        </a>
      </section>

      <footer className="lp-foot">
        <p>
          Built for ETHGlobal Agentic Markets, December 2026. Quotes and swaps through the Uniswap API; AI on Groq.{" "}
          <a href={REPO}>Source on GitHub</a>.
        </p>
        <p className="lp-small">
          Lint runs on mainnet with real money. It is a hackathon project: send small amounts.
        </p>
      </footer>
    </main>
  );
}
