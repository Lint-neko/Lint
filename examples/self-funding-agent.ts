/**
 * A self-funding agent. It works through a small task with Lint's AI, and when Lint answers 402
 * (out of credit) it pays for more on its own: it scans its own wallet, sends the leftovers Lint
 * accepts, claims each transfer, and carries on. No human is involved after it starts.
 *
 * Run it (Node 23.6+ runs TypeScript directly):
 *   AGENT_PRIVATE_KEY=0x... LINT_URL=https://your-lint-host node examples/self-funding-agent.ts
 * Optional: RPC_BASE, RPC_ARBITRUM, ... to send through your own nodes.
 */
import { createPublicClient, createWalletClient, encodeFunctionData, erc20Abi, http, type Address, type Chain, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { arbitrum, base, mainnet, optimism, unichain } from "viem/chains";

const LINT = (process.env.LINT_URL ?? "http://localhost:3077").replace(/\/$/, "");
const MODEL = "openai/gpt-oss-20b";
const CHAINS: Record<string, Chain> = { ethereum: mainnet, base, arbitrum, optimism, unichain };

const key = process.env.AGENT_PRIVATE_KEY;
if (!key || !/^0x[0-9a-fA-F]{64}$/.test(key)) throw new Error("Set AGENT_PRIVATE_KEY to the agent's own wallet key.");
const account = privateKeyToAccount(key as Hex);

const log = (message: string) => console.log(`[agent ${account.address.slice(0, 8)}] ${message}`);

interface ScanItem {
  chain: string;
  kind: "native" | "token";
  symbol: string;
  token: Address | null;
  verdict: string;
  sendRaw: string | null;
  creditUsd: number;
}

async function json<T>(res: Response): Promise<T> {
  const body = await res.json();
  if (!res.ok) throw new Error(body.error?.message ?? body.error ?? `HTTP ${res.status}`);
  return body as T;
}

/** Gets a Lint key by signing the same message a person signs on the page. */
async function getLintKey(): Promise<string> {
  const issuedAt = new Date().toISOString();
  // Must match challengeText in src/lib/challenge.ts.
  const message = `Lint: issue an API key for ${account.address}\nIssued at: ${issuedAt}`;
  const signature = await account.signMessage({ message });
  const { key } = await json<{ key: string }>(
    await fetch(`${LINT}/api/keys`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ address: account.address, issuedAt, signature }),
    }),
  );
  return key;
}

/** Follows the refill steps from Lint's 402: scan, send what it accepts, claim each transaction. */
async function refill(refillInfo: { depositAddress: Address | null; scan: string; claim: { url: string } }): Promise<void> {
  if (!refillInfo.depositAddress) throw new Error("Lint is not accepting deposits right now.");
  log("Out of credit. Checking my own wallet for leftovers Lint will take…");
  const scan = await json<{ items: ScanItem[] }>(await fetch(refillInfo.scan));
  const accepted = scan.items.filter((i) => i.verdict === "accept" && i.sendRaw);
  if (accepted.length === 0) throw new Error("No leftovers Lint will take. I can't pay for more, so I'm stopping.");

  // Keep ETH for gas: an agent that sells its gas money can't pay for its next refill. Spare ETH is
  // sold only when there is nothing else, and Lint's sendRaw already leaves enough behind for fees.
  const tokens = accepted.filter((i) => i.kind === "token");
  const toSell = tokens.length > 0 ? tokens : accepted;
  if (tokens.length === 0) log("No tokens to sell, so I'm selling spare ETH. Lint leaves enough behind for fees.");
  log(`Selling ${toSell.length} leftover(s) to Lint, worth about $${toSell.reduce((s, i) => s + i.creditUsd, 0).toFixed(2)} in credit.`);

  const byChain = new Map<string, ScanItem[]>();
  for (const item of toSell) byChain.set(item.chain, [...(byChain.get(item.chain) ?? []), item]);

  for (const [chainKey, items] of byChain) {
    const chain = CHAINS[chainKey];
    const transport = http(process.env[`RPC_${chainKey.toUpperCase()}`]);
    const wallet = createWalletClient({ account, chain, transport });
    const reader = createPublicClient({ chain, transport });
    // Tokens first, ETH last: Lint's sendRaw for ETH already leaves a reserve for these fees.
    const ordered = [...items].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "native" ? 1 : -1));
    for (const item of ordered) {
      const hash =
        item.kind === "native"
          ? await wallet.sendTransaction({ to: refillInfo.depositAddress, value: BigInt(item.sendRaw!) })
          : await wallet.sendTransaction({
              to: item.token!,
              data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [refillInfo.depositAddress, BigInt(item.sendRaw!)] }),
            });
      await reader.waitForTransactionReceipt({ hash });
      const claimed = await json<{ account: { balanceUsd: number } }>(
        await fetch(refillInfo.claim.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ chain: chainKey, txHash: hash }),
        }),
      );
      log(`Sold ${item.symbol} on ${chainKey} to Lint. Balance now $${claimed.account.balanceUsd.toFixed(4)}.`);
    }
  }
}

/** One step of the task. On 402 it refills from its own wallet and tries once more. */
async function ask(lintKey: string, question: string, retried = false): Promise<string> {
  const res = await fetch(`${LINT}/v1/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${lintKey}`, "content-type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      reasoning_effort: "low",
      max_completion_tokens: 600,
      messages: [{ role: "user", content: question }],
    }),
  });
  if (res.status === 402 && !retried) {
    const body = await res.json();
    log(`Lint answered 402: ${body.error.message}`);
    await refill(body.lint.refill);
    return ask(lintKey, question, true);
  }
  const body = await json<{ choices: { message: { content: string } }[] }>(res);
  log(`(that answer cost $${res.headers.get("x-lint-cost-usd") ?? "?"})`);
  return body.choices[0].message.content.trim();
}

const TASK = [
  "In two sentences: what is 'dust' in a crypto wallet?",
  "Name two ways dust tokens can be dangerous to a wallet owner. One line each.",
  "In one sentence, why might an AI agent want to sell its own dust?",
];

const lintKey = await getLintKey();
log("Got a Lint key by signing with my wallet. Starting the task.");
for (const [i, step] of TASK.entries()) {
  log(`Step ${i + 1}: ${step}`);
  console.log(`\n${await ask(lintKey, step)}\n`);
}
log("Task done. I paid for it myself.");
