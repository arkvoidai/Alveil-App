export interface EnvConfig {
  supabaseUrl: string | null;
  supabaseAnonKey: string | null;
  isSupabaseConfigured: boolean;
  notice: string | null;
}

function normalizeEnvValue(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function getEnvConfig(): EnvConfig {
  const rawUrl = normalizeEnvValue(import.meta.env.VITE_SUPABASE_URL);
  const rawKey = normalizeEnvValue(import.meta.env.VITE_SUPABASE_ANON_KEY);

  if (!rawUrl || !rawKey || !isValidHttpUrl(rawUrl)) {
    return {
      supabaseUrl: null,
      supabaseAnonKey: null,
      isSupabaseConfigured: false,
      notice:
        'Cloud features (magic-link sign-in, waitlist sync, and recipe backup) are offline because Supabase keys are not configured. Local workbench features work without an account.',
    };
  }

  return {
    supabaseUrl: rawUrl,
    supabaseAnonKey: rawKey,
    isSupabaseConfigured: true,
    notice: null,
  };
}

export const ENV = getEnvConfig();
