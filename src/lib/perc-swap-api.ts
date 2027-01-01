/**
 * Asks the swap service and its coin list from the visitor's own browser, without a key. Each visitor may ask about thirty things a
 * minute, so everything on the page asks through here: the price of the swap first, then a search, then the figures; at most one
 * price and one coin question at once, spaced out, and quiet until the time the service names when it says stop.
 */
import { PERC_SWAP_COINS, PERC_SWAP_V2 } from "./perc-swap";

export class SwapBusy extends Error { override name = "SwapBusy"; }
/** The service answered with a refusal: `body` says why. */
export class SwapRefused extends Error { override name = "SwapRefused"; constructor(readonly status: number, readonly body: unknown) { super(`status ${status}`); } }
type Tools = { fetch: typeof fetch; now: () => number; wait: (ms: number) => Promise<void>; /** Milliseconds an answer may take. */ answer?: number };
/** In a minute, and in ten seconds. A little under what is allowed, so another tab does not run into the wall. */
export const SWAP_ASKS = { minute: 26, short: 4, shortMs: 10_000, gap: 350 };
export type SwapAskKind = "price" | "search" | "figures";
const RANK: Record<SwapAskKind, number> = { price: 0, search: 1, figures: 2 };

export function swapApi(tools: Tools) {
  type Job = { url: string; kind: SwapAskKind; signal: AbortSignal | undefined; ok: (v: unknown) => void; no: (e: unknown) => void };
  const line: Job[] = [], past: Record<"price" | "coins", number[]> = { price: [], coins: [] }, running = { price: false, coins: false }; let quietUntil = 0;
  const laneOf = (kind: SwapAskKind) => (kind === "price" ? "price" : "coins");
  const all = () => [...past.price, ...past.coins].sort((a, b) => a - b);
  /** How long the next question of this kind has to wait. The coin list has a small window of its own. */
  const rest = (kind: SwapAskKind) => {
    const now = tools.now(), minute = all().filter((t) => now - t < 60_000), mine = past[laneOf(kind)].filter((t) => now - t < SWAP_ASKS.shortMs), last = minute[minute.length - 1] ?? -Infinity;
    // Two places in every minute are kept free for the price of the swap.
    const most = kind === "price" ? SWAP_ASKS.minute : SWAP_ASKS.minute - 2;
    return Math.max(0, quietUntil - now, last + SWAP_ASKS.gap - now, minute.length >= most ? minute[minute.length - most]! + 60_000 - now : 0, kind !== "price" && mine.length >= SWAP_ASKS.short ? mine[mine.length - SWAP_ASKS.short]! + SWAP_ASKS.shortMs - now : 0);
  };
  const heard = (r: Response) => {
    const left = Number(r.headers.get("x-ratelimit-remaining") ?? NaN), reset = Number(r.headers.get("x-ratelimit-reset") ?? NaN) * 1000;
    if (r.status !== 429 && !(left <= 0)) return;
    // The visitor's clock can be wrong, so the pause has a floor and a ceiling.
    const pause = Number.isFinite(reset) ? reset - tools.now() : 4_000;
    quietUntil = Math.max(quietUntil, tools.now() + Math.min(20_000, Math.max(1_000, pause)));
  };
  /** A slow answer of the coin list never holds back the price: each has its own turn. */
  async function run(lane: "price" | "coins") {
    if (running[lane]) return; running[lane] = true;
    try {
      while (line.some((j) => laneOf(j.kind) === lane)) {
        for (let i = line.length - 1; i >= 0; i--) if (line[i]!.signal?.aborted) line.splice(i, 1)[0]!.no(new DOMException("Not needed any more", "AbortError"));
        const job = line.map((j, i) => ({ j, i })).filter((x) => laneOf(x.j.kind) === lane).sort((a, b) => RANK[a.j.kind] - RANK[b.j.kind] || a.i - b.i)[0]?.j;
        if (!job) break;
        const pause = rest(job.kind);
        // Short steps, so a question of higher rank that comes meanwhile goes first.
        if (pause > 0) { await tools.wait(Math.min(pause, 250)); continue; }
        line.splice(line.indexOf(job), 1); past[lane].push(tools.now()); for (const k of ["price", "coins"] as const) past[k] = past[k].filter((t) => tools.now() - t < 60_000);
        // A question that is never answered would hold every later one, so it ends by itself.
        const stop = new AbortController(), end = () => stop.abort(); let late = false; const timer = setTimeout(() => { late = true; end(); }, tools.answer ?? 10_000);
        job.signal?.addEventListener("abort", end); if (job.signal?.aborted) end();
        try {
          const r = await tools.fetch(job.url, { headers: { accept: "application/json" }, referrerPolicy: "origin", signal: stop.signal });
          heard(r);
          if (r.status === 429) throw new SwapBusy("Too many questions");
          const body: unknown = await r.json().catch(() => null);
          if (stop.signal.aborted) throw new DOMException("Not needed any more", "AbortError");
          if (!r.ok) throw new SwapRefused(r.status, body);
          job.ok(body);
        } catch (e) { job.no(late ? new SwapBusy("No answer in time") : e); } finally { clearTimeout(timer); job.signal?.removeEventListener("abort", end); }
      }
    } finally { running[lane] = false; }
  }
  const ask = (url: string, kind: SwapAskKind, signal?: AbortSignal) => new Promise<unknown>((ok, no) => { line.push({ url, kind, signal, ok, no }); void run(laneOf(kind)); });
  return {
    order: (path: string, signal?: AbortSignal) => ask(`${PERC_SWAP_V2}${path}`, "price", signal),
    search: (text: string, signal?: AbortSignal) => ask(`${PERC_SWAP_COINS}/search?query=${encodeURIComponent(text)}`, "search", signal),
    /** Up to a hundred coins at once. */
    coins: (mints: readonly string[], signal?: AbortSignal) => ask(`${PERC_SWAP_COINS}/search?query=${mints.slice(0, 100).join(",")}`, "figures", signal),
    list: (name: "toptraded" | "toptrending", signal?: AbortSignal) => ask(`${PERC_SWAP_COINS}/${name}/24h?limit=50`, "figures", signal),
    /** Hands over a signed swap. It has a limit of its own and is never held back. */
    send: async (signedTransaction: string, requestId: string): Promise<unknown> => {
      const r = await tools.fetch(`${PERC_SWAP_V2}/execute`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ signedTransaction, requestId }) });
      return r.json();
    },
  };
}
export type SwapApi = ReturnType<typeof swapApi>;
let shared: SwapApi | null = null;
/** The one line of questions of this page. */
export const swapService = (): SwapApi => (shared ??= swapApi({ fetch: (...a) => fetch(...a), now: () => Date.now(), wait: (ms) => new Promise((r) => setTimeout(r, ms)) }));
