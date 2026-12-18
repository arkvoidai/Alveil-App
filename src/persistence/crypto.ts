export const PBKDF2_ITERATIONS = 650_000;

export const PASSPHRASE_LOSS_WARNING =
  'ALVEIL never uploads your passphrase or keys. If you lose this passphrase, your encrypted project or .alveil file cannot be recovered.';

export interface EncryptionMetadata {
  readonly algorithm: 'AES-GCM-256';
  readonly kdf: 'PBKDF2-SHA-256';
  readonly iterations: number;
  readonly saltBase64: string;
  readonly ivBase64: string;
}

export class ProjectDecryptError extends Error {
  public readonly code: 'WRONG_PASSPHRASE_OR_CORRUPT' | 'WEBCRYPTO_UNAVAILABLE' | 'EMPTY_PASSPHRASE';

  constructor(
    message: string,
    code:
      | 'WRONG_PASSPHRASE_OR_CORRUPT'
      | 'WEBCRYPTO_UNAVAILABLE'
      | 'EMPTY_PASSPHRASE' = 'WRONG_PASSPHRASE_OR_CORRUPT',
  ) {
    super(message);
    this.name = 'ProjectDecryptError';
    this.code = code;
  }
}

function requireSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new ProjectDecryptError(
      'WebCrypto encryption is unavailable in this environment (HTTPS or localhost required).',
      'WEBCRYPTO_UNAVAILABLE',
    );
  }
  return subtle;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    bin += String.fromCharCode(...slice);
  }
  if (typeof btoa === 'function') {
    return btoa(bin);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function toExactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: ('encrypt' | 'decrypt')[],
): Promise<CryptoKey> {
  if (!passphrase || passphrase.length === 0) {
    throw new ProjectDecryptError(
      'Enter a passphrase to unlock this project.',
      'EMPTY_PASSPHRASE',
    );
  }
  const subtle = requireSubtleCrypto();
  const enc = new TextEncoder().encode(passphrase);
  const keyMaterial = await subtle.importKey('raw', enc, 'PBKDF2', false, [
    'deriveKey',
  ]);
  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toExactArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    usage,
  );
}

export async function encryptBytesWithPassphrase(
  plainBytes: Uint8Array,
  passphrase: string,
  options?: { iterations?: number },
): Promise<{ ciphertext: Uint8Array; metadata: EncryptionMetadata }> {
  const subtle = requireSubtleCrypto();
  const iterations = Math.max(PBKDF2_ITERATIONS, options?.iterations ?? PBKDF2_ITERATIONS);
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));

  const key = await deriveAesKey(passphrase, salt, iterations, ['encrypt']);
  const encryptedBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: toExactArrayBuffer(iv) },
    key,
    toExactArrayBuffer(plainBytes),
  );

  return {
    ciphertext: new Uint8Array(encryptedBuf),
    metadata: {
      algorithm: 'AES-GCM-256',
      kdf: 'PBKDF2-SHA-256',
      iterations,
      saltBase64: bytesToBase64(salt),
      ivBase64: bytesToBase64(iv),
    },
  };
}

export async function decryptBytesWithPassphrase(
  ciphertext: Uint8Array,
  passphrase: string,
  metadata: EncryptionMetadata,
): Promise<Uint8Array> {
  const subtle = requireSubtleCrypto();
  const salt = base64ToBytes(metadata.saltBase64);
  const iv = base64ToBytes(metadata.ivBase64);
  const key = await deriveAesKey(passphrase, salt, metadata.iterations, ['decrypt']);

  try {
    const plainBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: toExactArrayBuffer(iv) },
      key,
      toExactArrayBuffer(ciphertext),
    );
    return new Uint8Array(plainBuf);
  } catch {
    throw new ProjectDecryptError(
      'Incorrect passphrase or corrupted encrypted project data.',
      'WRONG_PASSPHRASE_OR_CORRUPT',
    );
  }
}
