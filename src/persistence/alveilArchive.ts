import { unzipSync, zipSync } from 'fflate';
import {
  ProjectDecryptError,
  type EncryptionMetadata,
} from './crypto';
import {
  decodeWorkspacePayload,
  encodeWorkspacePayload,
  type SavedWorkspacePayload,
} from './projectDb';

export interface AlveilArchiveManifest {
  readonly format: 'alveil-archive';
  readonly schemaVersion: 1;
  readonly projectName: string;
  readonly exportedAt: number;
  readonly datasetCount: number;
  readonly encrypted: boolean;
  readonly encryptionMeta: EncryptionMetadata | null;
  readonly compression: 'gzip' | 'none';
  readonly uncompressedByteSize: number;
}

export async function exportAlveilArchiveBytes(params: {
  projectName: string;
  payload: SavedWorkspacePayload;
  passphrase?: string;
}): Promise<Uint8Array> {
  const encoded = await encodeWorkspacePayload(params.payload, params.passphrase);
  const manifest: AlveilArchiveManifest = {
    format: 'alveil-archive',
    schemaVersion: 1,
    projectName: params.projectName.trim() || params.payload.workspaceName,
    exportedAt: Date.now(),
    datasetCount: params.payload.datasetOrder.length,
    encrypted: encoded.encrypted,
    encryptionMeta: encoded.encryptionMeta,
    compression: encoded.compression,
    uncompressedByteSize: encoded.uncompressedByteSize,
  };

  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  return zipSync(
    {
      'manifest.json': manifestBytes,
      'payload.bin': encoded.storedBytes,
    },
    { level: 0 }, // payload.bin is already gzipped or encrypted ciphertext
  );
}

export function inspectAlveilArchiveManifest(
  archiveBytes: Uint8Array,
): AlveilArchiveManifest {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(archiveBytes);
  } catch {
    throw new Error('Selected file is not a valid .alveil archive.');
  }

  const manifestRaw = entries['manifest.json'];
  if (!manifestRaw || !entries['payload.bin']) {
    throw new Error('Archive is missing required manifest.json or payload.bin entries.');
  }

  let parsed: AlveilArchiveManifest;
  try {
    parsed = JSON.parse(new TextDecoder().decode(manifestRaw)) as AlveilArchiveManifest;
  } catch {
    throw new Error('Archive manifest.json could not be parsed.');
  }

  if (parsed.format !== 'alveil-archive' || parsed.schemaVersion !== 1) {
    throw new Error('Unsupported .alveil archive format version.');
  }

  return parsed;
}

export async function importAlveilArchiveBytes(
  archiveBytes: Uint8Array,
  passphrase?: string,
): Promise<{
  manifest: AlveilArchiveManifest;
  payload: SavedWorkspacePayload;
}> {
  const manifest = inspectAlveilArchiveManifest(archiveBytes);
  const entries = unzipSync(archiveBytes);
  const payloadBin = entries['payload.bin']!;

  if (manifest.encrypted && (!passphrase || passphrase.length === 0)) {
    throw new ProjectDecryptError(
      'This .alveil archive is encrypted. Enter its passphrase to open.',
      'EMPTY_PASSPHRASE',
    );
  }

  const payload = await decodeWorkspacePayload({
    storedBytes: payloadBin,
    compression: manifest.compression,
    encrypted: manifest.encrypted,
    encryptionMeta: manifest.encryptionMeta,
    passphrase,
  });

  return { manifest, payload };
}
