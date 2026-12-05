"""Leftover token balances of experienced Ethereum wallets across 4 chains.
Sources: public RPC nodes, Uniswap default token list, DefiLlama prices. Aggregates only."""
import json, sys, time, random, statistics, urllib.request

CHAINS = {  # name: (chainId, rpc, llama prefix)
    "ethereum": (1, "https://ethereum-rpc.publicnode.com", "ethereum"),
    "arbitrum": (42161, "https://arb1.arbitrum.io/rpc", "arbitrum"),
    "optimism": (10, "https://mainnet.optimism.io", "optimism"),
    "base": (8453, "https://mainnet.base.org", "base"),
}
MC3 = "0xcA11bde05977b3631167028862bE2a173976CA11"
OUT, N_WALLETS = sys.argv[1], int(sys.argv[2])
random.seed(11)
T0 = time.time()

def http(url, data=None, tries=4):
    req = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json", "User-Agent": "leftover-survey/0.3"})
    err = None
    for attempt in range(tries):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except Exception as e:
            err = e; time.sleep(1.2 * (attempt + 1))
    raise err

def rpc(url, method, params):
    r = http(url, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode())
    if "error" in r: raise RuntimeError(r["error"])
    return r["result"]

pad = lambda n: int(n).to_bytes(32, "big")
def agg3(calls):
    cur, offs, bodies = 32 * len(calls), [], []
    for target, data in calls:
        body = bytes.fromhex(target[2:]).rjust(32, b"\0") + pad(1) + pad(0x60) + pad(len(data)) + data.ljust((len(data) + 31) // 32 * 32, b"\0")
        offs.append(pad(cur)); bodies.append(body); cur += len(body)
    return "0x82ad56cb" + (pad(0x20) + pad(len(calls)) + b"".join(offs) + b"".join(bodies)).hex()
def dec3(hexres):
    b = bytes.fromhex(hexres[2:]); n = int.from_bytes(b[32:64], "big"); out = []
    for i in range(n):
        e = 64 + int.from_bytes(b[64 + 32 * i: 96 + 32 * i], "big")
        ok = int.from_bytes(b[e:e + 32], "big"); dl = int.from_bytes(b[e + 64:e + 96], "big")
        out.append(int.from_bytes(b[e + 96:e + 128], "big") if ok and dl >= 32 else 0)
    return out
def balances(url, wallet, toks):
    out = []
    for i in range(0, len(toks), 150):
        part = toks[i:i + 150]
        calls = [(a, bytes.fromhex("70a08231") + bytes.fromhex(wallet[2:]).rjust(32, b"\0")) for a, *_ in part]
        out += dec3(rpc(url, "eth_call", [{"to": MC3, "data": agg3(calls)}, "latest"]))
        time.sleep(0.1)
    return out

# token universe: Uniswap default list, confident price only
tl = http("https://tokens.uniswap.org")["tokens"]
TOK = {}
for name, (cid, url, pre) in CHAINS.items():
    try: rpc(url, "eth_blockNumber", [])
    except Exception as e: print(f"skip {name}: node unreachable ({type(e).__name__})"); continue
    lst = {t["address"].lower(): t for t in tl if t.get("chainId") == cid}
    px, al = {}, list(lst)
    for i in range(0, len(al), 60):
        r = http("https://coins.llama.fi/prices/current/" + ",".join(f"{pre}:{a}" for a in al[i:i + 60]))
        for k, v in r.get("coins", {}).items():
            if v.get("price") and v.get("confidence", 0) >= 0.9: px[k.split(":")[1].lower()] = v["price"]
        time.sleep(0.25)
    TOK[name] = [(a, lst[a]["symbol"], int(lst[a]["decimals"]), px[a]) for a in al if a in px]
    print(f"{name}: {len(lst)} listed tokens, {len(TOK[name])} with a confident price")

# control: one public, token-rich address, to prove the balance reader works
ctrl = "0xd8da6bf26964af9d7eed9e03e53415d37aa96045"
c = balances(CHAINS["ethereum"][1], ctrl, TOK["ethereum"])
print(f"control check: a well-known public wallet holds {sum(1 for v in c if v)} of the listed Ethereum tokens")

# sample experienced senders from Ethereum blocks spread over about a day
eth = CHAINS["ethereum"][1]; latest = int(rpc(eth, "eth_blockNumber", []), 16); cand = set()
for k in range(24):
    blk = rpc(eth, "eth_getBlockByNumber", [hex(latest - k * 300), True])
    for tx in blk.get("transactions", []): cand.add(tx["from"].lower())
    time.sleep(0.15)
pool = random.sample(sorted(cand), min(len(cand), 900)); wallets = []; checked = 0
for a in pool:
    if len(wallets) >= N_WALLETS or time.time() - T0 > 170: break
    checked += 1
    try:
        nonce = int(rpc(eth, "eth_getTransactionCount", [a, "latest"]), 16)
        if not 20 <= nonce <= 3000: continue
        code = rpc(eth, "eth_getCode", [a, "latest"])
    except Exception: continue
    if code == "0x" or code.startswith("0xef0100"): wallets.append(a)
    time.sleep(0.05)
print(f"wallets: {len(cand)} senders seen, {checked} checked, {len(wallets)} kept (not a contract, 20 to 3000 transactions sent on Ethereum)")

MAJORS = {"USDC", "USDC.E", "USDBC", "USDT", "DAI", "WETH", "EURC", "USDS", "USDT0"}
rows = []
for w in wallets:
    if time.time() - T0 > 520: break
    row = {"held": 0, "crumbs": 0, "n_left": 0, "left_l1": 0.0, "left_l2": 0.0, "major_small": 0.0}
    for name, toks in TOK.items():
        try: bal = balances(CHAINS[name][1], w, toks)
        except Exception: continue
        for (a, sym, dec, px), v in zip(toks, bal):
            if not v: continue
            usd = v / 10 ** dec * px; row["held"] += 1
            if usd < 0.05: row["crumbs"] += 1
            elif usd < 25:
                if sym.upper() in MAJORS: row["major_small"] += usd
                else:
                    row["n_left"] += 1; row["left_l1" if name == "ethereum" else "left_l2"] += usd
    rows.append(row)
json.dump(rows, open(OUT, "w"))

def pct(xs, p): xs = sorted(xs); return xs[min(len(xs) - 1, int(p / 100 * len(xs)))]
n = len(rows); tot = [r["left_l1"] + r["left_l2"] for r in rows]; l2 = [r["left_l2"] for r in rows]; has = [x for x in tot if x > 0]
print(f"wallets analysed: {n}  (elapsed {time.time()-T0:.0f}s)")
print(f"listed tokens held per wallet: median {statistics.median([r['held'] for r in rows])}, p75 {pct([r['held'] for r in rows],75)}, max {max(r['held'] for r in rows)}")
print(f"wallets with at least one leftover (non-stablecoin, non-WETH, $0.05 to $25 per token): {len(has)}/{n} = {len(has)/n:.0%}")
print(f"leftover value per wallet, all chains: median ${statistics.median(tot):.2f} mean ${statistics.mean(tot):.2f} p75 ${pct(tot,75):.2f} p90 ${pct(tot,90):.2f} max ${max(tot):.2f}")
if has: print(f"among wallets with leftovers: median ${statistics.median(has):.2f} mean ${statistics.mean(has):.2f}")
print(f"of that, on low-fee chains only (Arbitrum, Optimism, Base): mean ${statistics.mean(l2):.2f}, wallets with any: {sum(1 for x in l2 if x>0)}/{n}")
print(f"leftovers sitting on Ethereum itself: mean ${statistics.mean([r['left_l1'] for r in rows]):.2f}")
ms = [r["major_small"] for r in rows]
print(f"small stablecoin and WETH balances (under $25 each): median ${statistics.median(ms):.2f} mean ${statistics.mean(ms):.2f}, wallets with any: {sum(1 for x in ms if x>0)}/{n}")
print(f"crumbs (under 5 cents) per wallet: mean {statistics.mean([r['crumbs'] for r in rows]):.1f}")
for lo, hi in [(0, 0.05), (0.05, 1), (1, 5), (5, 20), (20, 1e9)]:
    print(f"  wallets with total leftovers ${lo} to {hi if hi < 1e9 else 'up'}: {sum(1 for x in tot if lo <= x < hi)}")
