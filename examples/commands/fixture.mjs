// Deterministic audio for the demo: 1 kHz mono samples, so one sample is one millisecond.
// Nothing below knows where the silences are; detectGaps finds them in the samples.

const SILENCE_FLOOR = 0.02;
const SHORTEST_GAP_MS = 100;

function lcg(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/** `silences` is a list of [startMs, lengthMs]. Speech never falls under the silence floor. */
export function makeClip({ id, name, durationMs, silences, seed }) {
  const random = lcg(seed);
  const samples = new Float32Array(durationMs);
  for (let ms = 0; ms < durationMs; ms++) {
    const quiet = silences.some(
      ([start, length]) => ms >= start && ms < start + length,
    );
    const noise = random();
    const sign = random() < 0.5 ? -1 : 1;
    if (quiet) {
      samples[ms] = sign * noise * 0.004;
    } else {
      const phrase =
        Math.abs(Math.sin(ms / 173 + seed)) * Math.abs(Math.sin(ms / 47));
      samples[ms] = sign * (0.2 + 0.8 * phrase) * (0.35 + 0.65 * noise);
    }
  }
  return { id, name, durationMs, samples, revision: 1 };
}

export function detectGaps(samples) {
  const gaps = [];
  let start = -1;
  for (let ms = 0; ms <= samples.length; ms++) {
    const quiet = ms < samples.length && Math.abs(samples[ms]) < SILENCE_FLOOR;
    if (quiet && start < 0) start = ms;
    if (!quiet && start >= 0) {
      if (ms - start >= SHORTEST_GAP_MS)
        gaps.push({ startMs: start, lengthMs: ms - start });
      start = -1;
    }
  }
  return gaps;
}

/** The gaps at least `minimumMs` long, and what removing them would leave. Reads only. */
export function qualifying(clip, minimumMs) {
  const cuts = detectGaps(clip.samples).filter(
    (gap) => gap.lengthMs >= minimumMs,
  );
  const removedMs = cuts.reduce((sum, gap) => sum + gap.lengthMs, 0);
  return {
    minimumMs,
    cuts,
    removedMs,
    durationMs: clip.durationMs - removedMs,
  };
}

/** FNV-1a over the samples as 16-bit PCM: how the demo shows the original was not touched. */
export function fingerprint(samples) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < samples.length; i++) {
    const pcm = Math.round(samples[i] * 32767) & 0xffff;
    hash = Math.imul(hash ^ (pcm & 0xff), 0x01000193);
    hash = Math.imul(hash ^ (pcm >>> 8), 0x01000193);
  }
  return hash >>> 0;
}

export function clips() {
  return [
    makeClip({
      id: "interview",
      name: "Interview",
      durationMs: 20000,
      silences: [
        [3200, 800],
        [8600, 1400],
        [14500, 2200],
      ],
      seed: 7,
    }),
    makeClip({
      id: "roomtone",
      name: "Room tone",
      durationMs: 12000,
      silences: [
        [2000, 600],
        [7000, 1000],
      ],
      seed: 19,
    }),
  ];
}
