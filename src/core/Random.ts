/**
 * Alea PRNG.
 *
 * Evidence: the recovered bundle seeds terrain tiles with
 * `new window.alea(`${seed}#${layer}#${tileX}#${tileZ}`)` and the road
 * generator with `new window.alea(seed)`. Alea is Johannes Baagøe's
 * public-domain PRNG; this is the standard 32-bit implementation.
 */
export class Alea {
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private c = 1;

  constructor(seed: string | number) {
    const mash = mashFactory();
    this.s0 = mash(" ");
    this.s1 = mash(" ");
    this.s2 = mash(" ");
    this.s0 -= mash(seed);
    if (this.s0 < 0) this.s0 += 1;
    this.s1 -= mash(seed);
    if (this.s1 < 0) this.s1 += 1;
    this.s2 -= mash(seed);
    if (this.s2 < 0) this.s2 += 1;
  }

  /** Uniform value in [0, 1). */
  next(): number {
    const t = 2091639 * this.s0 + this.c * 2.3283064365386963e-10;
    this.s0 = this.s1;
    this.s1 = this.s2;
    this.c = t | 0;
    this.s2 = t - this.c;
    return this.s2;
  }
}

/**
 * Recovered cyclic random stream `si`. The original precomputes `count`
 * values `alea(seed)() * range - offset` and cycles through them.
 */
export class CycleFloat {
  private readonly values: number[] = [];
  private index = 0;

  constructor(seed: string, count = 101, range = 1, offset = 0) {
    const rand = new Alea(seed);
    for (let i = 0; i < count; i++) this.values.push(rand.next() * range - offset);
  }

  next(): number {
    if (this.index >= this.values.length) this.index = 0;
    return this.values[this.index++]!;
  }

  /** Value at a fixed cycle position (keeps a stream reproducible across rebuilds). */
  at(index: number): number {
    return this.values[((index % this.values.length) + this.values.length) % this.values.length]!;
  }
}

/** Recovered cyclic integer stream `bt`: `floor(alea(seed)() * mod)`. */
export class CycleInt {
  private readonly values: number[] = [];
  private index = 0;

  constructor(seed: string, count: number, mod = 3) {
    const rand = new Alea(seed);
    for (let i = 0; i < count; i++) this.values.push(Math.floor(rand.next() * mod));
  }

  next(): number {
    if (this.index >= this.values.length) this.index = 0;
    return this.values[this.index++]!;
  }
}

function mashFactory(): (data: unknown) => number {
  let n = 0xefc8249d;
  return (data: unknown): number => {
    const s = String(data);
    for (let i = 0; i < s.length; i++) {
      n += s.charCodeAt(i);
      let h = 0.02519603282416938 * n;
      n = h >>> 0;
      h -= n;
      h *= n;
      n = h >>> 0;
      h -= n;
      n += h * 0x100000000;
    }
    return (n >>> 0) * 2.3283064365386963e-10;
  };
}
