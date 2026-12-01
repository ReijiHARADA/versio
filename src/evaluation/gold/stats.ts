/** Document-level bootstrap: is a difference bigger than the noise of which papers we happened to pick? */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export type Interval = { mean: number; lo: number; hi: number };

export function bootstrapMean(values: number[], iterations = 4000, seed = 7): Interval {
  if (values.length === 0) return { mean: NaN, lo: NaN, hi: NaN };
  const rand = rng(seed);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const means: number[] = [];
  for (let k = 0; k < iterations; k++) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[Math.floor(rand() * values.length)];
    means.push(sum / values.length);
  }
  means.sort((a, b) => a - b);
  return { mean, lo: means[Math.floor(iterations * 0.025)], hi: means[Math.floor(iterations * 0.975)] };
}

/** Paired: per-document (b − a). The change is real only when the interval excludes 0. */
export function bootstrapDiff(a: number[], b: number[], iterations = 4000, seed = 7): Interval & { real: boolean } {
  if (a.length !== b.length) throw new Error("paired bootstrap needs the same documents on both sides");
  const r = bootstrapMean(a.map((x, i) => b[i] - x), iterations, seed);
  return { ...r, real: r.lo > 0 || r.hi < 0 };
}
