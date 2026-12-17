/**
 * Pure ES2022 byte-to-string and string-to-byte codecs (UTF-8, UTF-16LE, UTF-16BE, Windows-1252).
 * Zero DOM dependencies (no TextDecoder/TextEncoder) so core engines run identically
 * in strict ES2022 environments, Web Workers, and Node.
 */

const CP1252_UPPER: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};

export function decodeUtf8Strict(bytes: Uint8Array, fatal: boolean): string | null {
  const chunks: string[] = [];
  let current = '';
  let i = 0;

  const pushCodePoint = (cp: number) => {
    current += cp <= 0xffff ? String.fromCharCode(cp) : String.fromCodePoint(cp);
    if (current.length >= 8192) {
      chunks.push(current);
      current = '';
    }
  };

  while (i < bytes.length) {
    const b0 = bytes[i]!;
    if (b0 < 0x80) {
      pushCodePoint(b0);
      i += 1;
      continue;
    }

    if ((b0 & 0xe0) === 0xc0) {
      if (i + 1 >= bytes.length || (bytes[i + 1]! & 0xc0) !== 0x80) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
        i += 1;
        continue;
      }
      const cp = ((b0 & 0x1f) << 6) | (bytes[i + 1]! & 0x3f);
      if (cp < 0x80) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
      } else {
        pushCodePoint(cp);
      }
      i += 2;
      continue;
    }

    if ((b0 & 0xf0) === 0xe0) {
      if (
        i + 2 >= bytes.length ||
        (bytes[i + 1]! & 0xc0) !== 0x80 ||
        (bytes[i + 2]! & 0xc0) !== 0x80
      ) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
        i += 1;
        continue;
      }
      const cp =
        ((b0 & 0x0f) << 12) |
        ((bytes[i + 1]! & 0x3f) << 6) |
        (bytes[i + 2]! & 0x3f);
      if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
      } else {
        pushCodePoint(cp);
      }
      i += 3;
      continue;
    }

    if ((b0 & 0xf8) === 0xf0) {
      if (
        i + 3 >= bytes.length ||
        (bytes[i + 1]! & 0xc0) !== 0x80 ||
        (bytes[i + 2]! & 0xc0) !== 0x80 ||
        (bytes[i + 3]! & 0xc0) !== 0x80
      ) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
        i += 1;
        continue;
      }
      const cp =
        ((b0 & 0x07) << 18) |
        ((bytes[i + 1]! & 0x3f) << 12) |
        ((bytes[i + 2]! & 0x3f) << 6) |
        (bytes[i + 3]! & 0x3f);
      if (cp < 0x10000 || cp > 0x10ffff) {
        if (fatal) return null;
        pushCodePoint(0xfffd);
      } else {
        pushCodePoint(cp);
      }
      i += 4;
      continue;
    }

    if (fatal) return null;
    pushCodePoint(0xfffd);
    i += 1;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('');
}

export function decodeUtf16(bytes: Uint8Array, littleEndian: boolean): string {
  const chunks: string[] = [];
  let current = '';
  const limit = bytes.length - (bytes.length % 2);
  for (let i = 0; i < limit; i += 2) {
    const code = littleEndian
      ? bytes[i]! | (bytes[i + 1]! << 8)
      : (bytes[i]! << 8) | bytes[i + 1]!;
    current += String.fromCharCode(code);
    if (current.length >= 8192) {
      chunks.push(current);
      current = '';
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('');
}

export function decodeWindows1252(bytes: Uint8Array): string {
  const chunks: string[] = [];
  let current = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i]!;
    const mapped = b >= 0x80 && b <= 0x9f ? (CP1252_UPPER[b] ?? b) : b;
    current += String.fromCharCode(mapped);
    if (current.length >= 8192) {
      chunks.push(current);
      current = '';
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks.join('');
}
