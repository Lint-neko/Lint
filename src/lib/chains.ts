import { createPublicClient, http, type Chain, type PublicClient } from "viem";
import { arbitrum, base, mainnet, optimism, unichain } from "viem/chains";

export type ChainKey = "ethereum" | "base" | "arbitrum" | "optimism" | "unichain";

export interface ChainInfo {
  key: ChainKey;
  name: string;
  chain: Chain;
  /** Prefix DefiLlama uses for token prices on this chain. */
  llamaPrefix: string;
  /** OP-stack chains charge a separate L1 data fee on top of L2 gas. */
  opStack: boolean;
  explorer: string;
}

export const CHAINS: ChainInfo[] = [
  { key: "ethereum", name: "Ethereum", chain: mainnet, llamaPrefix: "ethereum", opStack: false, explorer: "https://etherscan.io" },
  { key: "base", name: "Base", chain: base, llamaPrefix: "base", opStack: true, explorer: "https://basescan.org" },
  { key: "arbitrum", name: "Arbitrum", chain: arbitrum, llamaPrefix: "arbitrum", opStack: false, explorer: "https://arbiscan.io" },
  { key: "optimism", name: "Optimism", chain: optimism, llamaPrefix: "optimism", opStack: true, explorer: "https://optimistic.etherscan.io" },
  { key: "unichain", name: "Unichain", chain: unichain, llamaPrefix: "unichain", opStack: true, explorer: "https://uniscan.xyz" },
];

/** Public endpoints that answered scripted requests on 5 Dec 2026. Override with RPC_<CHAIN> env vars. */
const DEFAULT_RPC: Record<ChainKey, string> = {
  ethereum: "https://ethereum-rpc.publicnode.com",
  base: "https://mainnet.base.org",
  arbitrum: "https://arb1.arbitrum.io/rpc",
  optimism: "https://mainnet.optimism.io",
  unichain: "https://mainnet.unichain.org",
};

const clients = new Map<ChainKey, PublicClient>();

export function getClient(key: ChainKey): PublicClient {
  const existing = clients.get(key);
  if (existing) return existing;
  const info = CHAINS.find((c) => c.key === key);
  if (!info) throw new Error(`Unknown chain ${key}`);
  const url = process.env[`RPC_${key.toUpperCase()}`] || DEFAULT_RPC[key];
  const client = createPublicClient({
    chain: info.chain,
    transport: http(url, { timeout: 15_000, retryCount: 2 }),
  }) as PublicClient;
  clients.set(key, client);
  return client;
}
