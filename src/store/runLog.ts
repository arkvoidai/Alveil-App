import {
  sanitizeRunLogEntry,
  type LocalRunMetadataEntry,
} from '../core/engine/RunLogSummary';

export const RUN_LOG_STORAGE_KEY = 'alveil.runlog.v1';
const MAX_RUN_LOG_ENTRIES = 500;
const RETENTION_MS = 30 * 86_400_000;

export function loadLocalRunLog(nowMs = Date.now()): LocalRunMetadataEntry[] {
  if (typeof window === 'undefined') {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(RUN_LOG_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    const cutoff = nowMs - RETENTION_MS;
    return parsed
      .map((item) => sanitizeRunLogEntry(item as LocalRunMetadataEntry))
      .filter((e) => e.runId.length > 0 && e.timestamp >= cutoff)
      .slice(-MAX_RUN_LOG_ENTRIES);
  } catch {
    return [];
  }
}

export function appendLocalRunLog(
  entry: LocalRunMetadataEntry,
  nowMs = Date.now(),
): LocalRunMetadataEntry[] {
  const sanitized = sanitizeRunLogEntry(entry);
  const current = loadLocalRunLog(nowMs);
  if (current.some((e) => e.runId === sanitized.runId)) {
    return current;
  }
  const next = [...current, sanitized].slice(-MAX_RUN_LOG_ENTRIES);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RUN_LOG_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

export function clearLocalRunLog(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(RUN_LOG_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
