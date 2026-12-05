"""Small native ETH balances left on low-fee chains by experienced Ethereum wallets. Aggregates only."""
import json, sys, time, random, statistics, urllib.request
L2 = {"arbitrum": "https://arb1.arbitrum.io/rpc", "optimism": "https://mainnet.optimism.io", "base": "https://mainnet.base.org",
      "zksync": "https://mainnet.era.zksync.io", "linea": "https://rpc.linea.build", "scroll": "https://rpc.scroll.io", "unichain": "https://mainnet.unichain.org"}
ETH = "https://ethereum-rpc.publicnode.com"
N = int(sys.argv[1]); random.seed(23); T0 = time.time()
def http(url, data=None, tries=3):
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", "User-Agent": "leftover-survey/0.4"}); err = None
    for a in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=20) as r: return json.load(r)
        except Exception as e: err = e; time.sleep(1.0 * (a + 1))
    raise err
def rpc(url, m, p):
    r = http(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": m, "params": p}).encode())
    if "error" in r: raise RuntimeError(r["error"])
    return r["result"]
px = http("https://coins.llama.fi/prices/current/coingecko:ethereum")["coins"]["coingecko:ethereum"]["price"]
live = {}
for k, u in L2.items():
    try: rpc(u, "eth_blockNumber", []); live[k] = u
    except Exception as e: print(f"skip {k}: unreachable")
print(f"ETH price ${px:.0f}; chains checked: {', '.join(live)}")
latest = int(rpc(ETH, "eth_blockNumber", []), 16); cand = set()
for k in range(24):
    for tx in rpc(ETH, "eth_getBlockByNumber", [hex(latest - 37 - k * 300), True]).get("transactions", []): cand.add(tx["from"].lower())
    time.sleep(0.1)
wallets = []; checked = 0
for a in random.sample(sorted(cand), min(len(cand), 900)):
    if len(wallets) >= N or time.time() - T0 > 130: break
    checked += 1
    try:
        nonce = int(rpc(ETH, "eth_getTransactionCount", [a, "latest"]), 16)
        if not 20 <= nonce <= 3000: continue
        code = rpc(ETH, "eth_getCode", [a, "latest"])
    except Exception: continue
    if code == "0x" or code.startswith("0xef0100"): wallets.append(a)
print(f"wallets: {checked} checked, {len(wallets)} kept (not a contract, 20 to 3000 Ethereum transactions)")
rows = []; per = {k: 0 for k in live}
for w in wallets:
    if time.time() - T0 > 330: break
    left = 0.0; n = 0; bigc = 0
    for k, u in live.items():
        try: usd = int(rpc(u, "eth_getBalance", [w, "latest"]), 16) / 1e18 * px
        except Exception: continue
        if 0.05 <= usd < 25: left += usd; n += 1; per[k] += 1
        elif usd >= 25: bigc += 1
    rows.append((left, n, bigc))
m = len(rows); lv = [r[0] for r in rows]; has = [x for x in lv if x > 0]
def pct(xs, p): xs = sorted(xs); return xs[min(len(xs) - 1, int(p / 100 * len(xs)))]
print(f"wallets analysed: {m} (elapsed {time.time()-T0:.0f}s)")
print(f"wallets with a small ETH balance ($0.05 to $25) on at least one low-fee chain: {len(has)}/{m} = {len(has)/m:.0%}")
print(f"small ETH per wallet, all: median ${statistics.median(lv):.2f} mean ${statistics.mean(lv):.2f} p75 ${pct(lv,75):.2f} p90 ${pct(lv,90):.2f} max ${max(lv):.2f}")
if has: print(f"among those with any: median ${statistics.median(has):.2f} mean ${statistics.mean(has):.2f}; chains per wallet median {statistics.median([r[1] for r in rows if r[1]])}")
print("wallets with a small balance, by chain: " + ", ".join(f"{k} {v}" for k, v in per.items()))
print(f"wallets holding $25 or more of ETH on some low-fee chain (not leftovers): {sum(1 for r in rows if r[2])}/{m}")
for lo, hi in [(0, 0.05), (0.05, 1), (1, 5), (5, 20), (20, 1e9)]:
    print(f"  wallets with small ETH totalling ${lo} to {hi if hi < 1e9 else 'up'}: {sum(1 for x in lv if lo <= x < hi)}")
