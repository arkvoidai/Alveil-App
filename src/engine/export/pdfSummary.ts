import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';

export interface PdfBarSegment {
  readonly label: string;
  readonly value: number;
  readonly tone: 'lime' | 'teal' | 'amber' | 'coral' | 'slate';
}

export interface PdfKpiItem {
  readonly label: string;
  readonly value: string;
  readonly subtext?: string;
}

export interface PdfKeyValueRow {
  readonly key: string;
  readonly value: string;
}

export interface PdfSummaryPayload {
  readonly title: string;
  readonly subtitle: string;
  readonly templateLabel: string;
  readonly generatedAtIso: string;
  readonly engineVersion: string;
  readonly kpis: readonly PdfKpiItem[];
  readonly barTitle: string;
  readonly barSegments: readonly PdfBarSegment[];
  readonly configurations: readonly PdfKeyValueRow[];
  readonly hashes: readonly PdfKeyValueRow[];
  readonly disclaimer?: string;
}

export interface PdfFontBytes {
  readonly regular: Uint8Array;
  readonly bold: Uint8Array;
}

let cachedFontBytes: PdfFontBytes | null = null;

export async function loadDefaultPdfFontBytes(): Promise<PdfFontBytes | null> {
  if (cachedFontBytes) return cachedFontBytes;
  if (typeof fetch !== 'function') return null;
  try {
    const [regRes, boldRes] = await Promise.all([
      fetch('/fonts/DejaVuSans.ttf'),
      fetch('/fonts/DejaVuSans-Bold.ttf'),
    ]);
    if (!regRes.ok || !boldRes.ok) return null;
    const [regBuf, boldBuf] = await Promise.all([
      regRes.arrayBuffer(),
      boldRes.arrayBuffer(),
    ]);
    cachedFontBytes = {
      regular: new Uint8Array(regBuf),
      bold: new Uint8Array(boldBuf),
    };
    return cachedFontBytes;
  } catch {
    return null;
  }
}

const TONE_RGB = {
  lime: rgb(0.45, 0.72, 0.08),
  teal: rgb(0.11, 0.56, 0.53),
  amber: rgb(0.84, 0.54, 0.06),
  coral: rgb(0.82, 0.25, 0.22),
  slate: rgb(0.38, 0.43, 0.49),
} as const;

function sanitizePdfText(text: string, hasUnicodeFont: boolean): string {
  const clean = text.replace(/[\r\n\t]+/g, ' ').trim();
  if (hasUnicodeFont) return clean;
  // Fallback only if custom TTF wasn't provided in an isolated environment
  return clean.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}

function truncateToWidth(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid)}...`;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo)}...` : '';
}

function drawKeyValueSection(params: {
  page: PDFPage;
  yStart: number;
  x: number;
  width: number;
  title: string;
  rows: readonly PdfKeyValueRow[];
  fontRegular: PDFFont;
  fontBold: PDFFont;
  hasUnicodeFont: boolean;
  maxRows: number;
  monoKeyWidth?: number;
}): number {
  const { page, x, width, fontRegular, fontBold, hasUnicodeFont } = params;
  let y = params.yStart;

  page.drawText(sanitizePdfText(params.title.toUpperCase(), hasUnicodeFont), {
    x,
    y,
    size: 8.5,
    font: fontBold,
    color: rgb(0.35, 0.39, 0.44),
  });
  y -= 8;
  page.drawLine({
    start: { x, y },
    end: { x: x + width, y },
    thickness: 0.75,
    color: rgb(0.84, 0.86, 0.88),
  });
  y -= 13;

  const keyColW = params.monoKeyWidth ?? 155;
  const valColW = Math.max(120, width - keyColW - 12);

  const visible = params.rows.slice(0, params.maxRows);
  for (let i = 0; i < visible.length; i += 1) {
    const row = visible[i]!;
    if (i % 2 === 0) {
      page.drawRectangle({
        x,
        y: y - 4,
        width,
        height: 15,
        color: rgb(0.97, 0.975, 0.98),
      });
    }
    const kText = truncateToWidth(
      sanitizePdfText(row.key, hasUnicodeFont),
      fontBold,
      8.5,
      keyColW - 6,
    );
    const vText = truncateToWidth(
      sanitizePdfText(row.value, hasUnicodeFont),
      fontRegular,
      8.5,
      valColW,
    );
    page.drawText(kText, {
      x: x + 4,
      y,
      size: 8.5,
      font: fontBold,
      color: rgb(0.14, 0.16, 0.19),
    });
    page.drawText(vText, {
      x: x + keyColW,
      y,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.22, 0.25, 0.29),
    });
    y -= 16;
  }

  return y - 6;
}

/**
 * Generates a compact, single-page A4 Unicode-capable PDF summary suitable for
 * audit packs and management sign-off.
 */
export async function buildOnePagePdfSummary(
  payload: PdfSummaryPayload,
  providedFonts?: PdfFontBytes | null,
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const fonts = providedFonts ?? (await loadDefaultPdfFontBytes());

  let fontRegular: PDFFont;
  let fontBold: PDFFont;
  let hasUnicodeFont = false;

  if (fonts) {
    doc.registerFontkit(fontkit);
    fontRegular = await doc.embedFont(fonts.regular, { subset: true });
    fontBold = await doc.embedFont(fonts.bold, { subset: true });
    hasUnicodeFont = true;
  } else {
    fontRegular = await doc.embedFont(StandardFonts.Helvetica);
    fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  }

  // A4 portrait: 595.28 x 841.89
  const pageWidth = 595.28;
  const pageHeight = 841.89;
  const margin = 38;
  const contentW = pageWidth - margin * 2;
  const page = doc.addPage([pageWidth, pageHeight]);

  // Top Obsidian-inspired header band
  page.drawRectangle({
    x: 0,
    y: pageHeight - 92,
    width: pageWidth,
    height: 92,
    color: rgb(0.055, 0.06, 0.07),
  });
  page.drawRectangle({
    x: 0,
    y: pageHeight - 95,
    width: pageWidth,
    height: 3,
    color: rgb(0.75, 0.96, 0.27), // ALVEIL lime accent bar
  });

  page.drawText('ALVEIL  ·  LOCAL AUDIT & REPORT SUMMARY', {
    x: margin,
    y: pageHeight - 28,
    size: 8.5,
    font: fontBold,
    color: rgb(0.75, 0.96, 0.27),
  });
  page.drawText(sanitizePdfText(payload.templateLabel, hasUnicodeFont), {
    x: pageWidth - margin - fontBold.widthOfTextAtSize(sanitizePdfText(payload.templateLabel, hasUnicodeFont), 9),
    y: pageHeight - 28,
    size: 9,
    font: fontBold,
    color: rgb(0.85, 0.87, 0.9),
  });

  page.drawText(
    truncateToWidth(sanitizePdfText(payload.title, hasUnicodeFont), fontBold, 17, contentW),
    {
      x: margin,
      y: pageHeight - 54,
      size: 17,
      font: fontBold,
      color: rgb(0.97, 0.98, 0.98),
    },
  );
  page.drawText(
    truncateToWidth(
      sanitizePdfText(
        `${payload.subtitle}  ·  Generated ${payload.generatedAtIso}  ·  Engine ${payload.engineVersion}`,
        hasUnicodeFont,
      ),
      fontRegular,
      8.5,
      contentW,
    ),
    {
      x: margin,
      y: pageHeight - 74,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.72, 0.75, 0.79),
    },
  );

  let y = pageHeight - 122;

  // KPI Grid (up to 6 items, 3 per row)
  const kpis = payload.kpis.slice(0, 6);
  const cols = 3;
  const gap = 10;
  const cardW = (contentW - gap * (cols - 1)) / cols;
  const cardH = 54;

  for (let i = 0; i < kpis.length; i += 1) {
    const kpi = kpis[i]!;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cx = margin + col * (cardW + gap);
    const cy = y - row * (cardH + gap) - cardH;

    page.drawRectangle({
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      color: rgb(0.965, 0.97, 0.975),
      borderColor: rgb(0.85, 0.87, 0.89),
      borderWidth: 0.75,
    });

    page.drawText(
      truncateToWidth(sanitizePdfText(kpi.label, hasUnicodeFont), fontBold, 7.5, cardW - 14),
      {
        x: cx + 8,
        y: cy + cardH - 15,
        size: 7.5,
        font: fontBold,
        color: rgb(0.38, 0.42, 0.47),
      },
    );
    page.drawText(
      truncateToWidth(sanitizePdfText(kpi.value, hasUnicodeFont), fontBold, 14, cardW - 14),
      {
        x: cx + 8,
        y: cy + cardH - 34,
        size: 14,
        font: fontBold,
        color: rgb(0.08, 0.1, 0.12),
      },
    );
    if (kpi.subtext) {
      page.drawText(
        truncateToWidth(sanitizePdfText(kpi.subtext, hasUnicodeFont), fontRegular, 7.5, cardW - 14),
        {
          x: cx + 8,
          y: cy + 8,
          size: 7.5,
          font: fontRegular,
          color: rgb(0.4, 0.44, 0.49),
        },
      );
    }
  }

  const kpiRowsCount = Math.ceil(kpis.length / cols);
  y -= kpiRowsCount * (cardH + gap) + 14;

  // Segmented Accounting / Outcome Bar
  page.drawText(sanitizePdfText(payload.barTitle.toUpperCase(), hasUnicodeFont), {
    x: margin,
    y,
    size: 8.5,
    font: fontBold,
    color: rgb(0.35, 0.39, 0.44),
  });
  y -= 18;

  const totalBar = payload.barSegments.reduce((s, seg) => s + Math.max(0, seg.value), 0);
  const barHeight = 14;
  page.drawRectangle({
    x: margin,
    y,
    width: contentW,
    height: barHeight,
    color: rgb(0.91, 0.92, 0.93),
  });

  if (totalBar > 0) {
    let cursorX = margin;
    for (const seg of payload.barSegments) {
      if (seg.value <= 0) continue;
      const segW = (seg.value / totalBar) * contentW;
      page.drawRectangle({
        x: cursorX,
        y,
        width: segW,
        height: barHeight,
        color: TONE_RGB[seg.tone],
      });
      cursorX += segW;
    }
  }

  y -= 16;
  let legendX = margin;
  for (const seg of payload.barSegments) {
    const labelStr = sanitizePdfText(`${seg.label}: ${seg.value.toLocaleString()}`, hasUnicodeFont);
    const estW = fontRegular.widthOfTextAtSize(labelStr, 8) + 18;
    if (legendX + estW > pageWidth - margin) {
      legendX = margin;
      y -= 13;
    }
    page.drawRectangle({
      x: legendX,
      y: y + 1,
      width: 7,
      height: 7,
      color: TONE_RGB[seg.tone],
    });
    page.drawText(labelStr, {
      x: legendX + 11,
      y,
      size: 8,
      font: fontRegular,
      color: rgb(0.2, 0.23, 0.27),
    });
    legendX += estW + 6;
  }

  y -= 24;

  // Configuration Section
  y = drawKeyValueSection({
    page,
    yStart: y,
    x: margin,
    width: contentW,
    title: 'Configuration & Scope',
    rows: payload.configurations,
    fontRegular,
    fontBold,
    hasUnicodeFont,
    maxRows: 8,
    monoKeyWidth: 160,
  });

  // Hashes & Provenance Section
  y = drawKeyValueSection({
    page,
    yStart: Math.max(140, y),
    x: margin,
    width: contentW,
    title: 'Cryptographic Hashes & Lineage',
    rows: payload.hashes,
    fontRegular,
    fontBold,
    hasUnicodeFont,
    maxRows: 8,
    monoKeyWidth: 175,
  });

  // Non-judgmental Disclaimer Footer
  const disclaimer =
    payload.disclaimer ??
    'This document records what checks and transformations were run locally and the resulting SHA-256 hashes for reproducibility. It does not assert accounting accuracy or legal compliance.';
  page.drawLine({
    start: { x: margin, y: 56 },
    end: { x: pageWidth - margin, y: 56 },
    thickness: 0.75,
    color: rgb(0.84, 0.86, 0.88),
  });

  const words = sanitizePdfText(disclaimer, hasUnicodeFont).split(/\s+/);
  const lines: string[] = [];
  let curLine = '';
  for (const w of words) {
    const cand = curLine ? `${curLine} ${w}` : w;
    if (fontRegular.widthOfTextAtSize(cand, 7.5) <= contentW) {
      curLine = cand;
    } else {
      if (curLine) lines.push(curLine);
      curLine = w;
    }
  }
  if (curLine) lines.push(curLine);

  lines.slice(0, 3).forEach((line, idx) => {
    page.drawText(line, {
      x: margin,
      y: 42 - idx * 10,
      size: 7.5,
      font: fontRegular,
      color: rgb(0.42, 0.45, 0.5),
    });
  });

  return doc.save();
}
