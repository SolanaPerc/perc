import { percReaderChecked, type PercReader, type PercReaderResult } from "./perc-reader";

/**
 * Fetches the reader: Lean code compiled to WebAssembly, in `public/reader`. Only `/reader` asks for it, once
 * the page has nothing better to do. If it does not come or stops, the page says so. There is no second reader to fall back on, and there must never be one.
 */
// `v` is the start of the file's SHA-256, so that no browser takes an older reader out of its memory. `perc-reader.test.ts` compares it.
const PLACE = "/reader/reader.mjs?v=743b254d2456", LONGEST = 45_000;
let ready: Promise<PercReader> | null = null, tries = 0;

/** "load": the files did not come. "read": the reader stopped or gave no answer. It never carries what was pasted. */
export class PercReaderGone extends Error {
  constructor(readonly at: "load" | "read") { super(at === "load" ? "the reader did not load" : "the reader stopped"); }
}
/** A browser may remember that a file did not come, so another try asks at another address. */
const drop = () => { ready = null; tries++; };

async function open(): Promise<PercReader> {
  // A whole address: Vite's development server refuses to import a file of `public` by its path alone.
  const place = new URL(tries ? `${PLACE}&try=${tries}` : PLACE, window.location.origin).href;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const late = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error("late")), LONGEST); });
    const reader = await Promise.race([(import(/* @vite-ignore */ place) as Promise<{ loadReader(): Promise<PercReader> }>).then((m) => m.loadReader()), late]);
    if (typeof reader?.read !== "function") throw new Error("no reader");
    return reader;
  } finally { clearTimeout(timer); }
}
export function percReaderReady(): Promise<PercReader> {
  return (ready ??= open().catch(() => { drop(); throw new PercReaderGone("load"); }));
}
/** The reader's own answer, unchanged. A reader that stopped is thrown away: its memory can no longer be trusted. */
export async function percRead(text: string, opts?: { messageOnly?: boolean }): Promise<PercReaderResult> {
  const reader = await percReaderReady();
  try { return percReaderChecked(reader.read(text, opts)); } catch { drop(); throw new PercReaderGone("read"); }
}
