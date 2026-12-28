#!/bin/sh
# Private Solana copy for PERC's mainnet setup: the engine's three mainnet programs (read from mainnet), the live
# SOL price account (time-shifted to now) and the USDC mint with its mint authority replaced by a throwaway key in
# /tmp/probe/r/auth.json, so the rehearsal can hand out stand-in USDC. Nothing here touches mainnet state.
PERC_ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p /tmp/probe/r && cd /tmp/probe/r
pkill -f solana-test-validator; sleep 1; rm -rf ledger
python3 - <<'P'
import json,base64,struct,time,urllib.request,os
AHEAD=int(os.environ.get("PERC_FEED_AHEAD","20"))  # seconds the price is stamped ahead of now, so a long rehearsal does not outlive it
def rpc(m,p):
    r=urllib.request.Request("https://api.mainnet-beta.solana.com",json.dumps({"jsonrpc":"2.0","id":1,"method":m,"params":p}).encode(),{"Content-Type":"application/json"})
    return json.load(urllib.request.urlopen(r,timeout=40))["result"]
def acct(k): return rpc("getAccountInfo",[k,{"encoding":"base64"}])["value"]
def save(k,v,d,name): json.dump({"pubkey":k,"account":{"lamports":v["lamports"],"data":[base64.b64encode(bytes(d)).decode(),"base64"],"owner":v["owner"],"executable":False,"rentEpoch":0,"space":len(d)}},open(name,"w"))
A="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def d58(s):
    n=0
    for c in s:n=n*58+A.index(c)
    return n.to_bytes(32,"big")
for name,prog in [("core","CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H"),("adapter","5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV"),("matcher","7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg")]:
    pd=base64.b64decode(acct(prog)["data"][0])[4:36]
    n=int.from_bytes(pd,"big"); s=""
    while n: s=A[n%58]+s; n//=58
    open(name+".so","wb").write(base64.b64decode(acct(s)["data"][0])[45:])
F="7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE"; v=acct(F); d=bytearray(base64.b64decode(v["data"][0]))
struct.pack_into("<q",d,93,int(time.time())+AHEAD); struct.pack_into("<q",d,101,int(time.time())+AHEAD-1); struct.pack_into("<Q",d,125,0); save(F,v,d,"pyth.json")
# With PERC_METEORA_FORK=1 the copy also holds Meteora's bonding-curve program, for the Meteora coin fee rehearsal.
if os.environ.get("PERC_METEORA_FORK")=="1":
    prog="dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN"; pd=base64.b64decode(acct(prog)["data"][0])[4:36]
    n=int.from_bytes(pd,"big"); s=""
    while n: s=A[n%58]+s; n//=58
    open("dbc.so","wb").write(base64.b64decode(acct(s)["data"][0])[45:])
# Gold's price account, time-shifted like SOL's, and the PERC coin (its mint authority is replaced below), for the margin and gold rehearsal.
G="2uPQGpm8X4ZkxMHxrAW1QuhXcse1AHEgPih6Xp9NuEWW"; v=acct(G); d=bytearray(base64.b64decode(v["data"][0]))
struct.pack_into("<q",d,93,int(time.time())+AHEAD); struct.pack_into("<q",d,101,int(time.time())+AHEAD-1); struct.pack_into("<Q",d,125,0); save(G,v,d,"gold.json")
P="2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc"; v=acct(P); d=bytearray(base64.b64decode(v["data"][0]))
open("perc.raw","wb").write(bytes(d)); json.dump({"lamports":v["lamports"],"owner":v["owner"]},open("perc.meta","w"))
U="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"; v=acct(U); d=bytearray(base64.b64decode(v["data"][0]))

open("usdc.raw","wb").write(bytes(d)); json.dump({"lamports":v["lamports"],"owner":v["owner"]},open("usdc.meta","w"))
P
bun -e 'import { Keypair } from "@solana/web3.js"; import { readFileSync, writeFileSync } from "node:fs";
const k = Keypair.generate(); writeFileSync("auth.json", JSON.stringify([...k.secretKey]));
const d = Buffer.from(readFileSync("usdc.raw")), m = JSON.parse(readFileSync("usdc.meta", "utf8")); d.writeUInt32LE(1, 0); k.publicKey.toBuffer().copy(d, 4);
writeFileSync("usdc.json", JSON.stringify({ pubkey: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", account: { lamports: m.lamports, data: [d.toString("base64"), "base64"], owner: m.owner, executable: false, rentEpoch: 0, space: d.length } }));
const pd = Buffer.from(readFileSync("perc.raw")), pm = JSON.parse(readFileSync("perc.meta", "utf8")); pd.writeUInt32LE(1, 0); k.publicKey.toBuffer().copy(pd, 4);
writeFileSync("perc.json", JSON.stringify({ pubkey: "2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc", account: { lamports: pm.lamports, data: [pd.toString("base64"), "base64"], owner: pm.owner, executable: false, rentEpoch: 0, space: pd.length } }));'
# Optional read-only Chainlink clone for the BTC compatibility rehearsal. Publication slots shift only on this private chain.
CHAINLINK_ARGS=""
if [ "$PERC_CHAINLINK_FORK" = 1 ]; then
python3 - <<'PYBTC'
import json,urllib.request,base64,struct
key="Cv4T27XbjVoKUYwP72NQQanvZeA7W4YF9L4EnYT9kx5o"
r=urllib.request.Request("https://api.mainnet-beta.solana.com",json.dumps({"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":[key,{"encoding":"base64"}]}).encode(),{"Content-Type":"application/json"})
a=json.load(urllib.request.urlopen(r,timeout=40))["result"]["value"]
b=bytearray(base64.b64decode(a["data"][0]));length=struct.unpack_from("<I",b,148)[0]
for i in range(length):struct.pack_into("<Q",b,200+i*48,1)
a["data"]=[base64.b64encode(b).decode(),"base64"];a["rentEpoch"]=0
json.dump({"pubkey":key,"account":a},open("chainlink.json","w"))
PYBTC
[ "$?" = 0 ] || exit 1
CHAINLINK_ARGS="--account Cv4T27XbjVoKUYwP72NQQanvZeA7W4YF9L4EnYT9kx5o chainlink.json"
fi
# With PERC_PYTH_COMPAT=1 the copy also holds the BTC and ETH price accounts of Pyth's second (Core Compatible) price
# program, time-shifted like SOL's and still owned by that program, for rehearse-pyth-compat.ts.
COMPAT_ARGS=""
if [ "$PERC_PYTH_COMPAT" = 1 ]; then
python3 - <<'PYCOMPAT'
import json,urllib.request,base64,struct,time,os
AHEAD=int(os.environ.get("PERC_FEED_AHEAD","20"))
for key in ["APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5","7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH"]:
    r=urllib.request.Request("https://api.mainnet-beta.solana.com",json.dumps({"jsonrpc":"2.0","id":1,"method":"getAccountInfo","params":[key,{"encoding":"base64"}]}).encode(),{"Content-Type":"application/json"})
    a=json.load(urllib.request.urlopen(r,timeout=40))["result"]["value"]
    b=bytearray(base64.b64decode(a["data"][0]))
    struct.pack_into("<q",b,93,int(time.time())+AHEAD); struct.pack_into("<q",b,101,int(time.time())+AHEAD-1); struct.pack_into("<Q",b,125,0)
    a["data"]=[base64.b64encode(b).decode(),"base64"];a["rentEpoch"]=0
    json.dump({"pubkey":key,"account":a},open("compat-"+key+".json","w"))
PYCOMPAT
[ "$?" = 0 ] || exit 1
COMPAT_ARGS="--account APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5 compat-APgzQGGdv2qCgBkX6aHVkrGePtBVDDg68GiqaM7rmtf5.json --account 7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH compat-7odryi4WfoMFHtv2eubdMgP1pqQMmdiXSK1N2tqZ2nRH.json"
fi
# With PERC_FEED_SO=<path to perc_feed.so> the copy also holds PERC's own price-account program (programs/perc-feed).
METEORA_ARGS=""; [ "$PERC_METEORA_FORK" = 1 ] && METEORA_ARGS="--upgradeable-program dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN dbc.so none"
FEED_ARGS=""; [ -n "$PERC_FEED_SO" ] && FEED_ARGS="--bpf-program 83RJbxVc5AViAdedES6B3njfScLHN9WJzHZeBQLYiYMh $PERC_FEED_SO"
N=none
# With PERC_VAULT_SO=<path to percolator_vault.so> and PERC_VAULT_ID=<any address> the copy also holds the engine author's vault program, for rehearse-vault.ts.
VAULT_ARGS=""; [ -n "$PERC_VAULT_SO" ] && VAULT_ARGS="--bpf-program $PERC_VAULT_ID $PERC_VAULT_SO"
# With PERC_FEED_SETTER_SO=<path to feed_setter.so> the price program's address holds the test-only setter (trading/feed-setter), so a rehearsal can move the copied SOL price.
[ -n "$PERC_FEED_SETTER_SO" ] && VAULT_ARGS="$VAULT_ARGS --bpf-program rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ $PERC_FEED_SETTER_SO"
# With PERC_METRIC_SO=<path to perc_metric.so> and PERC_METRIC_ID=<any address> the copy also holds PERC's metric-feed program (programs/perc-metric), for rehearse-metric.ts.
[ -n "$PERC_METRIC_SO" ] && VAULT_ARGS="$VAULT_ARGS --bpf-program $PERC_METRIC_ID $PERC_METRIC_SO"
# With PERC_BURN_FORK=1 the copy also holds everything a USDC to PERC swap touches (burn-fork.ts writes extra.args).
rm -f extra.args; [ "$PERC_BURN_FORK" = 1 ] && { bun "$PERC_ROOT/programs/pumpfolio-perps/trading/burn-fork.ts" || exit 1; }
# With PERC_PUMP_FORK=1 it also holds pump.fun and everything a SOL to PERC swap touches (pump-fork.ts writes extra-pump.args).
rm -f extra-pump.args; [ "$PERC_PUMP_FORK" = 1 ] && { bun "$PERC_ROOT/programs/pumpfolio-perps/trading/pump-fork.ts" || exit 1; }
nohup nix shell nixpkgs#solana-cli -c solana-test-validator --ledger ledger --reset --quiet \
 --upgradeable-program CD8iXoY6WgHvmmeULEcu1KdecKsEGucxD7YfkGEEnG4H core.so $N --upgradeable-program 5iwrujMGjp2v1JvYuAnEmEn29BZaaN16E2qN63zSHLFV adapter.so $N --upgradeable-program 7DeXwEVJwoVtzq2A3ZYBH986NnUhjFX8QaDwoGcAfkrg matcher.so $N \
 $FEED_ARGS $VAULT_ARGS $METEORA_ARGS $CHAINLINK_ARGS $COMPAT_ARGS --account 7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE pyth.json --account EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v usdc.json --account 2uPQGpm8X4ZkxMHxrAW1QuhXcse1AHEgPih6Xp9NuEWW gold.json --account 2egvfkeDNvEShcRkRCyWitcm7eR5pRxJaarHyyXRperc perc.json $(cat extra.args 2>/dev/null) $(cat extra-pump.args 2>/dev/null) > validator.log 2>&1 &
for i in $(seq 1 60); do curl -s http://127.0.0.1:8899 -H 'content-type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"getHealth"}' | grep -q '"ok"' && echo up && exit 0; sleep 1; done; echo down; tail -5 validator.log; exit 1
