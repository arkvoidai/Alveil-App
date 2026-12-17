import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ENV } from './env';

export type WaitlistInterest =
  | 'finance'
  | 'operations'
  | 'analyst'
  | 'freelancer'
  | 'team'
  | 'other';

export type RecipeKind = 'cleaning' | 'validation' | 'mapping';

export interface ProfileRow {
  id: string;
  display_name: string | null;
  plan: 'free' | 'pro' | 'business';
  created_at: string;
}

export interface RecipeRow {
  id: string;
  user_id: string;
  name: string;
  kind: RecipeKind;
  version: number;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

const FORBIDDEN_ROW_DATA_KEYS = new Set([
  'rows',
  'cells',
  'records',
  'rowdata',
  'row_data',
  'cellvalues',
  'cell_values',
  'spreadsheetdata',
  'raw',
  'displaytext',
  'samplevalues',
]);

const MAX_RECIPE_PAYLOAD_BYTES = 65_536;

function containsForbiddenRowPayload(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    if (value.length > 200) {
      return true;
    }
    return value.some((item) => containsForbiddenRowPayload(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_ROW_DATA_KEYS.has(key.toLowerCase())) {
      return true;
    }
    if (containsForbiddenRowPayload(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Hard privacy guard: ensures recipe payloads only hold rule/mapping metadata
 * and never spreadsheet contents or cell values.
 */
export function assertRecipeConfigOnly(payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  if (serialized.length > MAX_RECIPE_PAYLOAD_BYTES) {
    throw new Error(
      'Recipe payload exceeds the 64 KB configuration limit. Spreadsheet rows are never stored in Supabase.',
    );
  }
  if (containsForbiddenRowPayload(payload)) {
    throw new Error(
      'Rejected recipe payload: row data or cell values cannot be transmitted to Supabase.',
    );
  }
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!ENV.isSupabaseConfigured || !ENV.supabaseUrl || !ENV.supabaseAnonKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = createClient(ENV.supabaseUrl, ENV.supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export const supabase = getSupabaseClient();
export const supabaseConfigNotice = ENV.notice;
