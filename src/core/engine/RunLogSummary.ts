export interface LocalRunMetadataEntry {
  readonly runId: string;
  readonly operationId: string;
  readonly title: string;
  readonly timestamp: number;
  readonly durationMs: number;
  readonly inputRows: number;
  readonly outputRows: number;
}

export interface DailyActivityBucket {
  readonly dateKey: string; // YYYY-MM-DD (UTC or local day key)
  readonly label: string; // Short day label e.g. 'Mon', '12'
  readonly runs: number;
  readonly rowsProcessed: number;
}

const ALLOWED_KEYS = new Set<string>([
  'runId',
  'operationId',
  'title',
  'timestamp',
  'durationMs',
  'inputRows',
  'outputRows',
]);

/**
 * Strips any accidental extra keys so localStorage run history never contains
 * spreadsheet filenames, column headers, keys, or cell values.
 */
export function sanitizeRunLogEntry(raw: LocalRunMetadataEntry): LocalRunMetadataEntry {
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(raw)) {
    if (ALLOWED_KEYS.has(key)) {
      clean[key] = (raw as unknown as Record<string, unknown>)[key];
    }
  }
  return {
    runId: String(clean['runId'] ?? ''),
    operationId: String(clean['operationId'] ?? ''),
    title: String(clean['title'] ?? ''),
    timestamp: Number(clean['timestamp'] ?? 0),
    durationMs: Math.max(0, Math.round(Number(clean['durationMs'] ?? 0))),
    inputRows: Math.max(0, Math.round(Number(clean['inputRows'] ?? 0))),
    outputRows: Math.max(0, Math.round(Number(clean['outputRows'] ?? 0))),
  };
}

function formatDayKey(epochMs: number): string {
  const d = new Date(epochMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function buildDailyActivitySeries(
  entries: readonly LocalRunMetadataEntry[],
  days = 14,
  nowMs = Date.now(),
): DailyActivityBucket[] {
  const msPerDay = 86_400_000;
  const endDate = new Date(nowMs);
  endDate.setHours(12, 0, 0, 0);
  const endCenterMs = endDate.getTime();

  const bucketMap = new Map<string, { runs: number; rowsProcessed: number }>();
  for (const e of entries) {
    const key = formatDayKey(e.timestamp);
    const prev = bucketMap.get(key) ?? { runs: 0, rowsProcessed: 0 };
    bucketMap.set(key, {
      runs: prev.runs + 1,
      rowsProcessed: prev.rowsProcessed + Math.max(e.inputRows, e.outputRows),
    });
  }

  const out: DailyActivityBucket[] = [];
  const shortDays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const t = endCenterMs - offset * msPerDay;
    const d = new Date(t);
    const key = formatDayKey(t);
    const agg = bucketMap.get(key) ?? { runs: 0, rowsProcessed: 0 };
    out.push({
      dateKey: key,
      label: offset === 0 ? 'Today' : `${shortDays[d.getDay()]} ${d.getDate()}`,
      runs: agg.runs,
      rowsProcessed: agg.rowsProcessed,
    });
  }
  return out;
}
