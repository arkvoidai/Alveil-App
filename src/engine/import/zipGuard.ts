import { decodeUtf8Strict } from '../../core/model/encoding';
import { AlveilImportError } from './types';

export interface ZipGuardLimits {
  maxUncompressedBytes: number;
  maxEntries: number;
  maxCompressionRatio: number;
}

export const DEFAULT_ZIP_LIMITS: ZipGuardLimits = {
  maxUncompressedBytes: 300 * 1024 * 1024, // 300 MB
  maxEntries: 2000,
  maxCompressionRatio: 100,
};

export interface ZipDirectoryEntry {
  filename: string;
  compressedSize: number;
  uncompressedSize: number;
  compressionMethod: number;
}

export interface ZipInspectionSummary {
  entries: ZipDirectoryEntry[];
  entryCount: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  maxRatio: number;
  hasVbaMacroProject: boolean;
}

const EOCD_SIGNATURE = 0x06054b50;
const ZIP64_EOCD_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EOCD_SIGNATURE = 0x06064b50;
const CENTRAL_FILE_HEADER_SIGNATURE = 0x02014b50;
const UINT32_MAX = 0xffffffff;
const UINT16_MAX = 0xffff;

function readUint64Safe(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  return high * 4294967296 + low;
}

function findEocdOffset(bytes: Uint8Array, view: DataView): number {
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen <= bytes.length) {
        return i;
      }
    }
  }
  return -1;
}

/**
 * Inspects the ZIP Central Directory directly from bytes before any inflation occurs.
 * Protects against zip bombs (oversized uncompressed totals, extreme ratios, excessive entries)
 * and macro-enabled payloads (`xl/vbaProject.bin`).
 */
export function inspectZipCentralDirectory(
  bytes: Uint8Array,
  filename: string,
  limits: ZipGuardLimits = DEFAULT_ZIP_LIMITS,
): ZipInspectionSummary {
  if (bytes.byteLength < 22) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename,
      whatHappened: `"${filename}" is too small or truncated to be a valid XLSX archive.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Re-export the workbook from Excel or LibreOffice as .xlsx and try again.',
    });
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const eocdOffset = findEocdOffset(bytes, view);

  if (eocdOffset < 0) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename,
      whatHappened: `Could not locate a valid ZIP directory inside "${filename}".`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Verify the file is an unencrypted .xlsx spreadsheet (not legacy .xls or password-protected).',
    });
  }

  let totalEntries = view.getUint16(eocdOffset + 10, true);
  let cdSize = view.getUint32(eocdOffset + 12, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);

  // Check ZIP64 locator immediately preceding EOCD
  if (
    (totalEntries === UINT16_MAX ||
      cdSize === UINT32_MAX ||
      cdOffset === UINT32_MAX) &&
    eocdOffset >= 20
  ) {
    const locatorOffset = eocdOffset - 20;
    if (view.getUint32(locatorOffset, true) === ZIP64_EOCD_LOCATOR_SIGNATURE) {
      const zip64Offset = readUint64Safe(view, locatorOffset + 8);
      if (
        zip64Offset >= 0 &&
        zip64Offset + 56 <= bytes.length &&
        view.getUint32(zip64Offset, true) === ZIP64_EOCD_SIGNATURE
      ) {
        totalEntries = readUint64Safe(view, zip64Offset + 32);
        cdSize = readUint64Safe(view, zip64Offset + 40);
        cdOffset = readUint64Safe(view, zip64Offset + 48);
      }
    }
  }

  if (totalEntries > limits.maxEntries) {
    throw new AlveilImportError({
      code: 'ZIP_BOMB_REJECTED',
      filename,
      whatHappened: `"${filename}" declares ${totalEntries.toLocaleString()} archive entries, exceeding the safety limit of ${limits.maxEntries.toLocaleString()}.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Split the workbook into smaller sheets or export to CSV before importing.',
    });
  }

  if (cdOffset < 0 || cdOffset >= bytes.length || cdOffset + cdSize > bytes.length) {
    throw new AlveilImportError({
      code: 'PARSE_FAILED',
      filename,
      whatHappened: `"${filename}" has an out-of-bounds ZIP central directory.`,
      sourceUnchangedNote: 'Your source file on disk was not modified.',
      nextStep: 'Re-save the workbook in your spreadsheet editor and try again.',
    });
  }

  const entries: ZipDirectoryEntry[] = [];
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let totalCompressedBytes = 0;
  let totalUncompressedBytes = 0;
  let maxRatio = 0;
  let hasVbaMacroProject = false;

  for (let i = 0; i < totalEntries && cursor + 46 <= cdEnd; i += 1) {
    const sig = view.getUint32(cursor, true);
    if (sig !== CENTRAL_FILE_HEADER_SIGNATURE) {
      throw new AlveilImportError({
        code: 'PARSE_FAILED',
        filename,
        whatHappened: `Corrupted ZIP central directory entry in "${filename}".`,
        sourceUnchangedNote: 'Your source file on disk was not modified.',
        nextStep: 'Re-save the file as a clean .xlsx workbook and retry.',
      });
    }

    const compressionMethod = view.getUint16(cursor + 10, true);
    let compressedSize = view.getUint32(cursor + 20, true);
    let uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);

    const headerTotalLen = 46 + nameLen + extraLen + commentLen;
    if (cursor + headerTotalLen > cdEnd) {
      throw new AlveilImportError({
        code: 'PARSE_FAILED',
        filename,
        whatHappened: `Truncated archive entry metadata in "${filename}".`,
        sourceUnchangedNote: 'Your source file on disk was not modified.',
        nextStep: 'Verify the file download completed before importing.',
      });
    }

    const entryName =
      decodeUtf8Strict(bytes.subarray(cursor + 46, cursor + 46 + nameLen), false) ??
      '';

    // Inspect ZIP64 extra field (tag 0x0001) if sizes use 0xFFFFFFFF sentinels
    if (
      (compressedSize === UINT32_MAX || uncompressedSize === UINT32_MAX) &&
      extraLen >= 4
    ) {
      let ex = cursor + 46 + nameLen;
      const exEnd = ex + extraLen;
      while (ex + 4 <= exEnd) {
        const tag = view.getUint16(ex, true);
        const fieldSize = view.getUint16(ex + 2, true);
        if (ex + 4 + fieldSize > exEnd) {
          break;
        }
        if (tag === 0x0001) {
          let valOffset = ex + 4;
          if (uncompressedSize === UINT32_MAX && valOffset + 8 <= ex + 4 + fieldSize) {
            uncompressedSize = readUint64Safe(view, valOffset);
            valOffset += 8;
          }
          if (compressedSize === UINT32_MAX && valOffset + 8 <= ex + 4 + fieldSize) {
            compressedSize = readUint64Safe(view, valOffset);
          }
          break;
        }
        ex += 4 + fieldSize;
      }
    }

    const lowerName = entryName.toLowerCase();
    if (lowerName.endsWith('vbaproject.bin')) {
      hasVbaMacroProject = true;
    }

    totalCompressedBytes += compressedSize;
    totalUncompressedBytes += uncompressedSize;

    const ratio =
      compressedSize > 0
        ? uncompressedSize / compressedSize
        : uncompressedSize > 0
          ? Infinity
          : 1;
    if (ratio > maxRatio) {
      maxRatio = ratio;
    }

    if (totalUncompressedBytes > limits.maxUncompressedBytes) {
      const limitMb = Math.round(limits.maxUncompressedBytes / (1024 * 1024));
      const foundMb = Math.round(totalUncompressedBytes / (1024 * 1024));
      throw new AlveilImportError({
        code: 'ZIP_BOMB_REJECTED',
        filename,
        whatHappened: `"${filename}" expands to ${foundMb} MB, exceeding the ${limitMb} MB local safety limit.`,
        sourceUnchangedNote: 'Your source file on disk was not modified.',
        nextStep: 'Export individual worksheets to CSV or remove embedded media before importing.',
      });
    }

    if (ratio > limits.maxCompressionRatio && uncompressedSize > 1024 * 1024) {
      throw new AlveilImportError({
        code: 'ZIP_BOMB_REJECTED',
        filename,
        whatHappened: `Entry "${entryName}" in "${filename}" has a ${Math.round(ratio)}:1 compression ratio (limit ${limits.maxCompressionRatio}:1).`,
        sourceUnchangedNote: 'Your source file on disk was not modified.',
        nextStep: 'Re-export the spreadsheet as CSV or a fresh .xlsx without bloated XML padding.',
      });
    }

    entries.push({
      filename: entryName,
      compressedSize,
      uncompressedSize,
      compressionMethod,
    });

    cursor += headerTotalLen;
  }

  return {
    entries,
    entryCount: entries.length,
    totalCompressedBytes,
    totalUncompressedBytes,
    maxRatio,
    hasVbaMacroProject,
  };
}
