export interface CompressionResult {
  readonly compressed: boolean;
  readonly algorithm: 'gzip' | 'none';
  readonly bytes: Uint8Array;
  readonly originalByteLength: number;
}

function hasCompressionStream(): boolean {
  return (
    typeof CompressionStream !== 'undefined' &&
    typeof DecompressionStream !== 'undefined'
  );
}

async function pipeBytesThroughStream(
  bytes: Uint8Array,
  transform: TransformStream<Uint8Array, Uint8Array>,
): Promise<Uint8Array> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy]);
  const stream = blob.stream().pipeThrough(transform);
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (value && value.byteLength > 0) {
      chunks.push(value);
      total += value.byteLength;
    }
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export async function gzipCompressBytes(
  input: Uint8Array,
): Promise<CompressionResult> {
  if (!hasCompressionStream()) {
    return {
      compressed: false,
      algorithm: 'none',
      bytes: input,
      originalByteLength: input.byteLength,
    };
  }
  try {
    const cs = new CompressionStream('gzip') as unknown as TransformStream<
      Uint8Array,
      Uint8Array
    >;
    const compressedBytes = await pipeBytesThroughStream(input, cs);
    return {
      compressed: true,
      algorithm: 'gzip',
      bytes: compressedBytes,
      originalByteLength: input.byteLength,
    };
  } catch {
    return {
      compressed: false,
      algorithm: 'none',
      bytes: input,
      originalByteLength: input.byteLength,
    };
  }
}

export async function gzipDecompressBytes(
  input: Uint8Array,
  algorithm: 'gzip' | 'none',
): Promise<Uint8Array> {
  if (algorithm === 'none') {
    return input;
  }
  if (!hasCompressionStream()) {
    throw new Error(
      'This browser cannot decompress gzip project payloads (DecompressionStream missing).',
    );
  }
  const ds = new DecompressionStream('gzip') as unknown as TransformStream<
    Uint8Array,
    Uint8Array
  >;
  return pipeBytesThroughStream(input, ds);
}
