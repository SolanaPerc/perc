/**
 * The two short sounds at the end of a swap: one when it went through, a softer one when it did not. Made of plain tones by
 * the browser's own Web Audio, so there is no sound file and nothing is loaded. A browser allows sound only after a press:
 * `swapSound` is called in the press itself, and `end` when it is known what became of the swap.
 */
/** One tone: start (s), pitch from, pitch to (Hz), glide (s), length (s), loudness, attack (s). */
type Tone = readonly [number, number, number, number, number, number, number];
export type SwapTune = "done" | "failed";
/** `peak` is the loudest moment, of 1. Quiet beside music; the failed one is the quieter of the two to the ear. */
const TUNES: Record<SwapTune, { peak: number; tones: readonly Tone[] }> = {
  done: { peak: 0.34, tones: [[0, 987.77, 987.77, 0, 0.1, 0.3, 0.002], [0, 1975.53, 1975.53, 0, 0.08, 0.08, 0.002], [0.08, 1318.51, 1318.51, 0, 0.7, 0.32, 0.003], [0.08, 2637.02, 2637.02, 0, 0.35, 0.09, 0.003], [0.08, 3955.5, 3955.5, 0, 0.18, 0.03, 0.003]] },
  failed: { peak: 0.42, tones: [[0, 392, 392, 0, 0.16, 0.3, 0.004], [0, 784, 784, 0, 0.11, 0.1, 0.004], [0.12, 311.13, 293.66, 0.14, 0.4, 0.34, 0.005], [0.12, 622.25, 587.33, 0.14, 0.26, 0.12, 0.005]] },
};

/** The sound as numbers between -1 and 1, `rate` of them a second. Starts and ends at nothing, so it never clicks. */
export function swapTune(name: SwapTune, rate: number): Float32Array<ArrayBuffer> {
  const { peak, tones } = TUNES[name], all = new Float32Array(Math.ceil(Math.max(...tones.map((t) => t[0] + t[4])) * rate));
  for (const [start, from, to, glide, length, loud, attack] of tones) {
    const first = Math.floor(start * rate); let turn = 0;
    for (let i = 0, n = Math.floor(length * rate); i < n; i++) {
      const t = i / rate; turn += (2 * Math.PI * (glide ? from * (to / from) ** Math.min(1, t / glide) : from)) / rate;
      all[first + i]! += loud * Math.min(1, t / attack) * Math.exp((-5.2 * t) / length) * Math.min(1, (length - t) / 0.012) * Math.sin(turn);
    }
  }
  const top = all.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return all.map((v) => (v / top) * peak);
}

/* On or off, remembered on the device. On until the visitor says otherwise. */
const KEY = "perc-swap-sound-v1", hears = new Set<() => void>();
let on = true, refused = false;
export const swapSoundOn = (): boolean => { try { if (!refused) on = window.localStorage.getItem(KEY) !== "off"; } catch { /* storage refused: as last set on this page */ } return on; };
export function swapSoundSet(next: boolean) {
  on = next; refused = false;
  try { if (next) window.localStorage.removeItem(KEY); else window.localStorage.setItem(KEY, "off"); } catch { refused = true; /* storage refused: until this page is closed */ }
  hears.forEach((f) => f());
}
/** Tells of every change, also of one in another tab. */
export function swapSoundHear(tell: () => void): () => void {
  const far = (e: StorageEvent) => { if (e.key === KEY || e.key === null) tell(); };
  hears.add(tell); window.addEventListener("storage", far);
  return () => { hears.delete(tell); window.removeEventListener("storage", far); };
}

export type SwapSound = { /** The swap is over: plays its sound, or nothing without a name. Only the first call counts. */ end: (tune?: SwapTune) => void };
/** Opens the sound for one swap. Call it in the visitor's own press. Never throws: a browser that refuses stays silent. */
export function swapSound(): SwapSound {
  let audio: AudioContext | null = null, over = false;
  const open = () => { if (audio || over || !swapSoundOn()) return; try { audio = new AudioContext(); audio.resume().catch(() => undefined); } catch { audio = null; } };
  open();
  // Switched on while the swap is on its way: that is a press too.
  const leave = swapSoundHear(open);
  return { end(tune) { if (over) return; over = true; leave(); if (audio) void ring(audio, swapSoundOn() ? tune : undefined); } };
}
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
async function ring(audio: AudioContext, tune: SwapTune | undefined) {
  try {
    if (tune) {
      // A phone puts the page to sleep while its wallet is in front. A sound that cannot start now would come too late to mean anything.
      if (audio.state !== "running") await Promise.race([audio.resume(), pause(2_000)]);
      if (audio.state === "running") {
        const tones = swapTune(tune, audio.sampleRate), sound = audio.createBuffer(1, tones.length, audio.sampleRate), player = audio.createBufferSource();
        sound.copyToChannel(tones, 0); player.buffer = sound; player.connect(audio.destination); player.start();
        await pause(1_500);
      }
    }
    await audio.close();
  } catch { /* no sound, and nothing else is touched by it */ }
}
