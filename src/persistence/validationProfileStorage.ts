import {
  parseValidationProfileJson,
  type ValidationProfile,
} from '../core/validation/types';

export const VALIDATION_PROFILES_STORAGE_KEY = 'alveil.validation-profiles.v1';

export function loadSavedValidationProfiles(): ValidationProfile[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(VALIDATION_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    const out: ValidationProfile[] = [];
    for (const item of parsed) {
      try {
        out.push(parseValidationProfileJson(item));
      } catch {
        // Ignore malformed profile entries safely
      }
    }
    return out.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveValidationProfilesList(profiles: ValidationProfile[]): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.setItem(VALIDATION_PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore storage restriction
  }
}

export function upsertValidationProfileInStorage(
  profile: ValidationProfile,
): ValidationProfile[] {
  const cur = loadSavedValidationProfiles();
  const idx = cur.findIndex((p) => p.id === profile.id);
  const next = idx === -1 ? [profile, ...cur] : cur.map((p, i) => (i === idx ? profile : p));
  next.sort((a, b) => b.updatedAt - a.updatedAt);
  saveValidationProfilesList(next);
  return next;
}

export function deleteValidationProfileFromStorage(
  profileId: string,
): ValidationProfile[] {
  const next = loadSavedValidationProfiles().filter((p) => p.id !== profileId);
  saveValidationProfilesList(next);
  return next;
}

export function clearAllSavedValidationProfiles(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(VALIDATION_PROFILES_STORAGE_KEY);
  } catch {
    // Ignore
  }
}
