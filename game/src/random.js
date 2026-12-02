// A small seeded random number generator (mulberry32): the same seed gives the same
// wave pattern, which is what makes the screenshot scenes repeatable frame for frame.

export function createRandom(seed) {
  let a = seed | 0;
  return function random() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random float in [min, max) from a seeded generator. */
export function range(random, min, max) {
  return min + random() * (max - min);
}

/** A random integer in [min, max] inclusive from a seeded generator. */
export function intRange(random, min, max) {
  return min + Math.floor(random() * (max - min + 1));
}
