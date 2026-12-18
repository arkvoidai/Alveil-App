import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { encodeUtf8 } from '../../core/model/hash';
import type { CsvDelimiterOption, EncodingOption } from '../import/types';
import { encodeTextToBytes, neutralizeFormulaInjection } from './pureExporters';
import type {
  ReconciliationReportOptions,
  ReconciliationRun,
  ReviewAnnotation,
} from '../reconciliation/types';

type ReportCellInput = string | number | boolean | null | undefined;

export interface ReconciliationSheetSpec {
  name: string;
  headers: string[];
  rows: ReportCellInput[][];
  textColumnIndices: number[];
  columnWidths: number[];
}

export function defaultReconciliationReportOptions(
  run: ReconciliationRun,
): ReconciliationReportOptions {
  const baseA = run.config.leftDataset.filename.replace(/\.[^/.]+$/, '');
  const baseB = run.config.rightDataset.filename.replace(/\.[^/.]+$/, '');
  return {
    filename: `alveil-compare-${baseA}-vs-${baseB}.xlsx`,
    includeSourceDetails: true,
    sheets: {
      summary: true,
      matches: true,
      differences: true,
      onlyInA: true,
      onlyInB: true,
      duplicates: true,
      ambiguous: true,
      missingAndInvalid: true,
      reviewNotes: true,
      howThisWasMade: true,
    },
    includedComparisonIds: run.config.comparisons.map((c) => c.id),
  };
}

function buildSheetMatrix(spec: ReconciliationSheetSpec): XLSX.WorkSheet {
  const sheet: XLSX.WorkSheet = {};
  const textSet = new Set(spec.textColumnIndices);

  for (let c = 0; c < spec.headers.length; c += 1) {
    const addr = XLSX.utils.encode_cell({ r: 0, c });
    const val = neutralizeFormulaInjection(spec.headers[c] ?? '');
    sheet[addr] = { t: 's', v: val };
  }

  for (let r = 0; r < spec.rows.length; r += 1) {
    const row = spec.rows[r]!;
    for (let c = 0; c < spec.headers.length; c += 1) {
      const rawCell = row[c];
      if (rawCell === null || rawCell === undefined) {
        continue;
      }
      const addr = XLSX.utils.encode_cell({ r: r + 1, c });
      if (textSet.has(c)) {
        const textVal = neutralizeFormulaInjection(String(rawCell));
        sheet[addr] = { t: 's', v: textVal, z: '@' };
      } else if (typeof rawCell === 'number' && Number.isFinite(rawCell)) {
        sheet[addr] = { t: 'n', v: rawCell };
      } else if (typeof rawCell === 'boolean') {
        sheet[addr] = { t: 'b', v: rawCell };
      } else {
        const textVal = neutralizeFormulaInjection(String(rawCell));
        sheet[addr] = { t: 's', v: textVal };
      }
    }
  }

  const maxRow = Math.max(0, spec.rows.length);
  const maxCol = Math.max(0, spec.headers.length - 1);
  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: maxRow, c: maxCol },
  });
  sheet['!cols'] = spec.columnWidths.map((wch) => ({ wch }));
  return sheet;
}

function columnIndexToLetters(index: number): string {
  let n = index;
  let letters = '';
  while (n >= 0) {
    letters = String.fromCharCode((n % 26) + 65) + letters;
    n = Math.floor(n / 26) - 1;
  }
  return letters;
}

function enhanceWorkbookXlsxStylesAndFreeze(
  rawBytes: Uint8Array,
  specs: ReconciliationSheetSpec[],
): Uint8Array {
  const files = unzipSync(rawBytes);

  const styledStylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<fonts count="2">' +
    '<font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><color rgb="FFF7F7F1"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0A0A0A"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left/><right/><top/><bottom style="thin"><color rgb="FFCDD1D4"/></bottom><diagonal/></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="3">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '</cellXfs>' +
    '</styleSheet>';

  files['xl/styles.xml'] = strToU8(styledStylesXml);

  specs.forEach((spec, idx) => {
    const sheetPath = `xl/worksheets/sheet${idx + 1}.xml`;
    const sheetBytes = files[sheetPath];
    if (!sheetBytes) {
      return;
    }
    let xml = strFromU8(sheetBytes);

    const freezeXml =
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
    if (xml.includes('<sheetViews>')) {
      xml = xml.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, freezeXml);
    } else {
      xml = xml.replace('<sheetData>', `${freezeXml}<sheetData>`);
    }

    xml = xml.replace(
      /(<row\s+r="1"[^>]*>)([\s\S]*?)(<\/row>)/,
      (_full, open: string, inner: string, close: string) => {
        const styledInner = inner.replace(/<c\s+([^>]*?)>/g, (_m, attrs: string) => {
          const cleanAttrs = attrs.replace(/\s*s="\d+"/, '');
          return `<c ${cleanAttrs} s="1">`;
        });
        return `${open}${styledInner}${close}`;
      },
    );

    if (spec.textColumnIndices.length > 0) {
      const colLetters = spec.textColumnIndices.map(columnIndexToLetters);
      const colRegex = new RegExp(
        `<c\\s+r="(${colLetters.join('|')})([2-9]\\d*|\\d{2,})"([^>]*?)>`,
        'g',
      );
      xml = xml.replace(colRegex, (_m, col: string, rowNum: string, rest: string) => {
        const cleanRest = rest.replace(/\s*s="\d+"/, '');
        return `<c r="${col}${rowNum}"${cleanRest} s="2">`;
      });
    }

    files[sheetPath] = strToU8(xml);
  });

  return zipSync(files, { mtime: new Date(Date.UTC(2026, 0, 1)) });
}

export function buildReconciliationReportSpecs(
  run: ReconciliationRun,
  annotations: Record<string, ReviewAnnotation>,
  options: ReconciliationReportOptions,
): ReconciliationSheetSpec[] {
  const specs: ReconciliationSheetSpec[] = [];
  const includedCompSet = new Set(options.includedComparisonIds);
  const includedComps = run.config.comparisons.filter((c) =>
    includedCompSet.has(c.id),
  );
  const includeSrc = options.includeSourceDetails;

  if (options.sheets.summary) {
    const s = run.summary;
    const rows: ReportCellInput[][] = [
      ['File A total input rows', s.left.totalInputRows, run.config.leftDataset.filename],
      ['File B total input rows', s.right.totalInputRows, run.config.rightDataset.filename],
      ['Matches (exact)', s.exactMatchCount, 'Unique pairs agreeing on all compared columns'],
      ['Different (matched pairs)', s.differencePairCount, `${s.differenceFieldCount} field discrepancies`],
      ['Only in file A', s.onlyInACount, 'Unique records present only in File A'],
      ['Only in file B', s.onlyInBCount, 'Unique records present only in File B'],
      ['Duplicate groups', s.duplicateGroupCount, `${s.duplicateRowCount} total records in duplicate groups`],
      ['Needs review (Ambiguous)', s.ambiguousGroupCount, `${s.ambiguousRowCount} records in multi-hit groups`],
      ['Missing ID and invalid', s.missingOrInvalidCount, 'Excluded from matching and preserved cleanly'],
      ['Match rate (denominator-explicit)', s.explicitRateStatement, 'Denominator includes all input rows'],
    ];
    specs.push({
      name: 'Summary',
      headers: ['Metric', 'Value', 'Detail'],
      rows,
      textColumnIndices: [],
      columnWidths: [34, 24, 58],
    });
  }

  if (options.sheets.matches) {
    const headers = ['ID'];
    for (const c of includedComps) {
      const label =
        c.leftColumnName === c.rightColumnName
          ? c.leftColumnName
          : `${c.leftColumnName} / ${c.rightColumnName}`;
      headers.push(`${label} (File A)`, `${label} (File B)`);
    }
    if (includeSrc) {
      headers.push('File A Row', 'File B Row');
    }
    const rows = run.results
      .filter((r) => r.category === 'match')
      .map((r) => {
        const out: ReportCellInput[] = [r.displayKey];
        for (const c of includedComps) {
          const label =
            c.leftColumnName === c.rightColumnName
              ? c.leftColumnName
              : `${c.leftColumnName} / ${c.rightColumnName}`;
          const matchedVal = r.allMatchedValues.find((v) => v.label === label);
          out.push(matchedVal?.leftValue ?? '—', matchedVal?.rightValue ?? '—');
        }
        if (includeSrc) {
          out.push(r.leftRowNumbers[0] ?? null, r.rightRowNumbers[0] ?? null);
        }
        return out;
      });
    specs.push({
      name: 'Matches',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: headers.map((_, idx) => (idx === 0 ? 22 : 20)),
    });
  }

  if (options.sheets.differences) {
    const headers = [
      'ID',
      'Column',
      'File A Value',
      'File B Value',
      'Numeric Delta',
      'Tolerance / Rule',
      ...(includeSrc ? ['File A Row', 'File B Row'] : []),
      'Reason',
    ];
    const rows: ReportCellInput[][] = [];
    for (const r of run.results) {
      if (r.category !== 'differs') {
        continue;
      }
      for (const d of r.discrepancies) {
        if (includedCompSet.size > 0 && !includedCompSet.has(d.comparisonId)) {
          continue;
        }
        rows.push([
          r.displayKey,
          d.columnLabel,
          d.leftRawDisplay,
          d.rightRawDisplay,
          d.numericDelta ?? null,
          d.toleranceUsed ?? d.ruleApplied,
          ...(includeSrc
            ? [r.leftRowNumbers[0] ?? null, r.rightRowNumbers[0] ?? null]
            : []),
          d.reasonText,
        ]);
      }
    }
    specs.push({
      name: 'Differences',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: includeSrc
        ? [20, 22, 22, 22, 16, 18, 12, 12, 52]
        : [20, 22, 22, 22, 16, 18, 52],
    });
  }

  if (options.sheets.onlyInA) {
    const headers = [
      'ID',
      'Primary Value',
      ...(includeSrc ? ['File A Row', 'Filename', 'Sheet'] : []),
      'Reason',
    ];
    const rows = run.results
      .filter((r) => r.category === 'only-in-A')
      .map((r) => [
        r.displayKey,
        r.leftValuePreview,
        ...(includeSrc
          ? [
              r.leftRowNumbers[0] ?? null,
              run.config.leftDataset.filename,
              run.config.leftDataset.sheetName ?? '—',
            ]
          : []),
        r.reasonText,
      ]);
    specs.push({
      name: 'Only in File A',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: includeSrc ? [20, 24, 12, 26, 18, 48] : [20, 24, 48],
    });
  }

  if (options.sheets.onlyInB) {
    const headers = [
      'ID',
      'Primary Value',
      ...(includeSrc ? ['File B Row', 'Filename', 'Sheet'] : []),
      'Reason',
    ];
    const rows = run.results
      .filter((r) => r.category === 'only-in-B')
      .map((r) => [
        r.displayKey,
        r.rightValuePreview,
        ...(includeSrc
          ? [
              r.rightRowNumbers[0] ?? null,
              run.config.rightDataset.filename,
              run.config.rightDataset.sheetName ?? '—',
            ]
          : []),
        r.reasonText,
      ]);
    specs.push({
      name: 'Only in File B',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: includeSrc ? [20, 24, 12, 26, 18, 48] : [20, 24, 48],
    });
  }

  if (options.sheets.duplicates) {
    const headers = ['ID', 'File Side', 'Group Size', 'Original Row Numbers'];
    const rows = run.duplicateGroups.map((g) => [
      g.displayKey,
      `File ${g.side}`,
      g.groupSize,
      g.originalRowNumbers.join(', '),
    ]);
    specs.push({
      name: 'Duplicate groups',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: [22, 12, 14, 44],
    });
  }

  if (options.sheets.ambiguous) {
    const headers = [
      'ID',
      'File A Count',
      'File B Count',
      'File A Rows',
      'File B Rows',
      'Why skipped',
    ];
    const rows = run.ambiguousGroups.map((g) => [
      g.displayKey,
      g.leftCount,
      g.rightCount,
      g.leftRows.map((x) => x.originalRowNumber).join(', '),
      g.rightRows.map((x) => x.originalRowNumber).join(', '),
      g.reasonText,
    ]);
    specs.push({
      name: 'Needs review',
      headers,
      rows,
      textColumnIndices: [0],
      columnWidths: [22, 14, 14, 24, 24, 54],
    });
  }

  if (options.sheets.missingAndInvalid) {
    const headers = [
      'Side',
      'Disposition',
      ...(includeSrc ? ['Original Row #'] : []),
      'Reason',
    ];
    const missingRows = [
      ...run.dispositionsA.filter(
        (d) => d.disposition === 'MISSING_KEY' || d.disposition === 'INVALID_KEY',
      ),
      ...run.dispositionsB.filter(
        (d) => d.disposition === 'MISSING_KEY' || d.disposition === 'INVALID_KEY',
      ),
    ];
    const rows = missingRows.map((d) => [
      `File ${d.side}`,
      d.disposition,
      ...(includeSrc ? [d.originalRowNumber] : []),
      d.reasonText,
    ]);
    specs.push({
      name: 'Missing ID and invalid',
      headers,
      rows,
      textColumnIndices: [],
      columnWidths: includeSrc ? [12, 18, 16, 60] : [12, 18, 60],
    });
  }

  if (options.sheets.reviewNotes) {
    const headers = ['Result ID', 'ID Key', 'Category', 'Review State', 'Note', 'Updated'];
    const rows: ReportCellInput[][] = [];
    for (const r of run.results) {
      const ann = annotations[r.id];
      if (!ann || (ann.state === 'unreviewed' && ann.note.trim().length === 0)) {
        continue;
      }
      rows.push([
        r.id,
        r.displayKey,
        r.dispositionCode,
        ann.state,
        ann.note,
        new Date(ann.updatedAt).toISOString(),
      ]);
    }
    specs.push({
      name: 'Review notes',
      headers,
      rows,
      textColumnIndices: [0, 1],
      columnWidths: [22, 22, 24, 16, 46, 26],
    });
  }

  if (options.sheets.howThisWasMade) {
    const rows: ReportCellInput[][] = [
      ['Run ID', run.id],
      ['Software Version', run.softwareVersion],
      ['Executed At (UTC)', new Date(run.completedAt).toISOString()],
      ['Duration (ms)', run.durationMs],
      ['File A Filename', run.config.leftDataset.filename],
      ['File A Sheet', run.config.leftDataset.sheetName ?? 'Single sheet / CSV'],
      ['File A Source', run.config.leftDataset.usedCleanedDataset ? 'Cleaned derived dataset' : 'Original imported dataset'],
      [
        'File A Cleaning Steps',
        run.config.leftDataset.cleaningStepSummaries.length > 0
          ? run.config.leftDataset.cleaningStepSummaries.join(' -> ')
          : 'None',
      ],
      ['File B Filename', run.config.rightDataset.filename],
      ['File B Sheet', run.config.rightDataset.sheetName ?? 'Single sheet / CSV'],
      ['File B Source', run.config.rightDataset.usedCleanedDataset ? 'Cleaned derived dataset' : 'Original imported dataset'],
      [
        'File B Cleaning Steps',
        run.config.rightDataset.cleaningStepSummaries.length > 0
          ? run.config.rightDataset.cleaningStepSummaries.join(' -> ')
          : 'None',
      ],
      [
        'ID Columns',
        run.config.keyParts
          .map(
            (k, idx) =>
              `Part ${idx + 1}: ${k.leftColumnName} <-> ${k.rightColumnName} [trim=${k.normalisation.trimSpaces}, collapse=${k.normalisation.collapseSpaces}, ignoreCase=${k.normalisation.ignoreCapitals}, stripZeros=${k.normalisation.removeLeadingZeros}, stdNum=${k.normalisation.standardizeNumbers.enabled}, stdDate=${k.normalisation.standardizeDates.enabled}]`,
          )
          .join(' | '),
      ],
      [
        'Compared Columns',
        run.config.comparisons
          .map(
            (c) =>
              `${c.leftColumnName} <-> ${c.rightColumnName} (${c.rule}${c.rule === 'number-tolerance' ? `: ${c.toleranceKind} ${c.toleranceValue}` : ''})`,
          )
          .join(' | ') || 'ID presence check only',
      ],
      ['Accounting Denominator', run.summary.explicitRateStatement],
    ];
    specs.push({
      name: 'How this was made',
      headers: ['Parameter', 'Value'],
      rows,
      textColumnIndices: [],
      columnWidths: [32, 76],
    });
  }

  return specs;
}

export function buildStyledXlsxFromSpecs(
  specs: ReconciliationSheetSpec[],
  onProgress?: (percent: number, sheetName: string) => void,
  shouldAbort?: () => boolean,
): Uint8Array {
  if (specs.length === 0) {
    throw new Error('Select at least one sheet to export.');
  }

  const wb = XLSX.utils.book_new();
  wb.Props = {
    CreatedDate: new Date(Date.UTC(2026, 0, 1)),
    ModifiedDate: new Date(Date.UTC(2026, 0, 1)),
  };
  const total = specs.length;

  for (let i = 0; i < total; i += 1) {
    if (shouldAbort?.()) {
      throw new Error('Report export cancelled');
    }
    const spec = specs[i]!;
    onProgress?.(Math.round(((i + 0.5) / (total + 1)) * 90), spec.name);
    const sheet = buildSheetMatrix(spec);
    XLSX.utils.book_append_sheet(wb, sheet, spec.name.slice(0, 31));
  }

  if (shouldAbort?.()) {
    throw new Error('Report export cancelled');
  }

  onProgress?.(92, 'Formatting & freezing headers');
  const baseArray = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  const styledBytes = enhanceWorkbookXlsxStylesAndFreeze(
    new Uint8Array(baseArray),
    specs,
  );
  onProgress?.(100, 'Done');
  return styledBytes;
}

export function buildReconciliationXlsxBytes(
  run: ReconciliationRun,
  annotations: Record<string, ReviewAnnotation>,
  options: ReconciliationReportOptions,
  onProgress?: (percent: number, sheetName: string) => void,
  shouldAbort?: () => boolean,
): Uint8Array {
  const specs = buildReconciliationReportSpecs(run, annotations, options);
  return buildStyledXlsxFromSpecs(specs, onProgress, shouldAbort);
}

export interface DifferencesCsvOptions {
  delimiter: Exclude<CsvDelimiterOption, 'auto'>;
  encoding: Exclude<EncodingOption, 'auto'>;
  includeUtf8Bom?: boolean;
  includeSourceDetails?: boolean;
}

export function buildDifferencesCsvString(
  run: ReconciliationRun,
  options: Pick<DifferencesCsvOptions, 'delimiter' | 'includeSourceDetails'>,
): string {
  const includeSrc = options.includeSourceDetails ?? true;
  const headers = [
    'ID',
    'Column',
    'File A Value',
    'File B Value',
    'Numeric Delta',
    'Tolerance / Rule',
    ...(includeSrc ? ['File A Row', 'File B Row'] : []),
    'Reason',
  ].map(neutralizeFormulaInjection);

  const rows: string[][] = [headers];

  for (const r of run.results) {
    if (r.category !== 'differs') {
      continue;
    }
    for (const d of r.discrepancies) {
      rows.push([
        neutralizeFormulaInjection(r.displayKey),
        neutralizeFormulaInjection(d.columnLabel),
        neutralizeFormulaInjection(d.leftRawDisplay),
        neutralizeFormulaInjection(d.rightRawDisplay),
        d.numericDelta !== undefined ? String(d.numericDelta) : '',
        neutralizeFormulaInjection(d.toleranceUsed ?? d.ruleApplied),
        ...(includeSrc
          ? [
              r.leftRowNumbers[0] !== undefined ? String(r.leftRowNumbers[0]) : '',
              r.rightRowNumbers[0] !== undefined ? String(r.rightRowNumbers[0]) : '',
            ]
          : []),
        neutralizeFormulaInjection(d.reasonText),
      ]);
    }
  }

  return Papa.unparse(rows, { delimiter: options.delimiter });
}

export function buildDifferencesCsvBytes(
  run: ReconciliationRun,
  options: DifferencesCsvOptions,
): Uint8Array {
  const csv = buildDifferencesCsvString(run, options);
  if (options.encoding === 'utf-8' && options.includeUtf8Bom) {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const body = encodeUtf8(csv);
    const combined = new Uint8Array(bom.length + body.length);
    combined.set(bom, 0);
    combined.set(body, bom.length);
    return combined;
  }
  return encodeTextToBytes(csv, options.encoding);
}
