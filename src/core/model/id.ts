const CROCKFORD_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export interface IdGenerator {
  next(prefix?: string): string;
  now(): number;
}

function encodeTime48(timeMs: number): string {
  let value = Math.max(0, Math.floor(timeMs));
  const chars = new Array<string>(10);
  for (let i = 9; i >= 0; i -= 1) {
    const mod = value % 32;
    chars[i] = CROCKFORD_ALPHABET[mod]!;
    value = Math.floor(value / 32);
  }
  return chars.join('');
}

function encodeRandom80(bytes: Uint8Array): string {
  // Encode 16 random 5-bit Base32 chars from 10 bytes (80 bits)
  let out = '';
  let bitBuffer = 0;
  let bitCount = 0;
  for (let i = 0; i < 10; i += 1) {
    bitBuffer = (bitBuffer << 8) | (bytes[i] ?? 0);
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      const idx = (bitBuffer >>> bitCount) & 31;
      out += CROCKFORD_ALPHABET[idx]!;
    }
  }
  return out;
}

function fallbackEntropyBytes(count: number, seedState: { val: number }): Uint8Array {
  const out = new Uint8Array(count);
  for (let i = 0; i < count; i += 1) {
    seedState.val = (seedState.val + 0x6d2b79f5) >>> 0;
    let t = Math.imul(seedState.val ^ (seedState.val >>> 15), 1 | seedState.val);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    out[i] = ((t ^ (t >>> 14)) >>> 0) & 0xff;
  }
  return out;
}

/**
 * Generates monotonic, lexicographically sortable 26-character ULIDs using pure ES2022 primitives.
 * Uses globalThis.crypto.getRandomValues when available, with a deterministic PRNG fallback.
 */
export function createUlidGenerator(options?: {
  clock?: () => number;
  seed?: number;
}): IdGenerator {
  const clock = options?.clock ?? (() => Date.now());
  const prngState = { val: (options?.seed ?? Date.now()) >>> 0 };
  let lastTime = -1;
  let lastRandom: Uint8Array = new Uint8Array(10);

  const nextBytes = (): Uint8Array => {
    const maybeCrypto = (
      globalThis as unknown as {
        crypto?: { getRandomValues?: (arr: Uint8Array) => Uint8Array };
      }
    ).crypto;
    if (maybeCrypto && typeof maybeCrypto.getRandomValues === 'function') {
      const buf = new Uint8Array(10);
      maybeCrypto.getRandomValues(buf);
      return buf;
    }
    return fallbackEntropyBytes(10, prngState);
  };

  return {
    now: () => clock(),
    next(prefix?: string): string {
      const nowMs = Math.max(0, Math.floor(clock()));
      let randomBytes: Uint8Array;
      if (nowMs === lastTime) {
        randomBytes = new Uint8Array(lastRandom);
        for (let i = 9; i >= 0; i -= 1) {
          if (randomBytes[i]! < 255) {
            randomBytes[i] = randomBytes[i]! + 1;
            break;
          }
          randomBytes[i] = 0;
        }
      } else {
        lastTime = nowMs;
        randomBytes = nextBytes();
      }
      lastRandom = randomBytes;
      const ulid = `${encodeTime48(nowMs)}${encodeRandom80(randomBytes)}`;
      return prefix ? `${prefix}_${ulid}` : ulid;
    },
  };
}

/**
 * Deterministic generator for unit tests, property tests, and cross-worker reproducibility checks.
 */
export function createDeterministicIdGenerator(
  fixedTimeMs = 1_760_000_000_000,
  startSeq = 0,
): IdGenerator {
  let counter = startSeq;
  return {
    now: () => fixedTimeMs + counter,
    next(prefix?: string): string {
      counter += 1;
      const timePart = encodeTime48(fixedTimeMs);
      const seqHex = counter.toString(32).toUpperCase().padStart(16, '0');
      const id = `${timePart}${seqHex.slice(-16)}`;
      return prefix ? `${prefix}_${id}` : id;
    },
  };
}

export const defaultIdGenerator: IdGenerator = createUlidGenerator();
