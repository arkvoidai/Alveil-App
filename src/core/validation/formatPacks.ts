import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/min';

export type FormatPackId =
  | 'email'
  | 'url'
  | 'iso-date'
  | 'phone'
  | 'iban'
  | 'gstin'
  | 'pan'
  | 'eu-vat';

export interface FormatPackParamSpec {
  readonly key: string;
  readonly label: string;
  readonly type: 'string' | 'boolean' | 'select';
  readonly required?: boolean;
  readonly options?: ReadonlyArray<{ readonly value: string; readonly label: string }>;
  readonly defaultValue: unknown;
  readonly helpText?: string;
}

export interface FormatPackValidationResult {
  readonly valid: boolean;
  readonly reason?: string;
}

export interface FormatPack {
  readonly id: FormatPackId;
  readonly label: string;
  readonly description: string;
  readonly checkNotice: 'Format check, not existence check';
  readonly params: readonly FormatPackParamSpec[];
  validate(value: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult;
}

export const FORMAT_CHECK_DISCLAIMER = 'Format check, not existence check' as const;

const IBAN_LENGTH_BY_COUNTRY: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22,
  BH: 22, BI: 27, BR: 29, BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24,
  DE: 22, DJ: 27, DK: 18, DO: 28, EE: 20, EG: 29, ES: 24, FI: 18,
  FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28,
  HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30,
  KW: 30, KZ: 20, LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21,
  LY: 25, MC: 27, MD: 24, ME: 22, MK: 19, MN: 20, MR: 27, MT: 31,
  MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29,
  RO: 24, RS: 22, RU: 33, SA: 24, SC: 31, SD: 18, SE: 24, SI: 19,
  SK: 24, SM: 27, SO: 23, ST: 25, SV: 28, TL: 23, TN: 24, TR: 26,
  UA: 29, VA: 22, VG: 24, XK: 20,
};

const GSTIN_VALID_STATES = new Set([
  '01', '02', '03', '04', '05', '06', '07', '08', '09', '10',
  '11', '12', '13', '14', '15', '16', '17', '18', '19', '20',
  '21', '22', '23', '24', '25', '26', '27', '28', '29', '30',
  '31', '32', '33', '34', '35', '36', '37', '38', '97', '99',
]);

const GSTIN_CODE_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const EU_VAT_PATTERNS: Readonly<Record<string, { label: string; regex: RegExp }>> = {
  AT: { label: 'Austria (ATU + 8 digits)', regex: /^ATU\d{8}$/ },
  BE: { label: 'Belgium (BE + 0/1 + 9 digits)', regex: /^BE[01]\d{9}$/ },
  BG: { label: 'Bulgaria (BG + 9 or 10 digits)', regex: /^BG\d{9,10}$/ },
  CY: { label: 'Cyprus (CY + 8 digits + 1 letter)', regex: /^CY\d{8}[A-Z]$/ },
  CZ: { label: 'Czechia (CZ + 8-10 digits)', regex: /^CZ\d{8,10}$/ },
  DE: { label: 'Germany (DE + 9 digits)', regex: /^DE\d{9}$/ },
  DK: { label: 'Denmark (DK + 8 digits)', regex: /^DK\d{8}$/ },
  EE: { label: 'Estonia (EE + 9 digits)', regex: /^EE\d{9}$/ },
  EL: { label: 'Greece (EL + 9 digits)', regex: /^(?:EL|GR)\d{9}$/ },
  ES: { label: 'Spain (ES + char + 7 digits + char)', regex: /^ES[A-Z0-9]\d{7}[A-Z0-9]$/ },
  FI: { label: 'Finland (FI + 8 digits)', regex: /^FI\d{8}$/ },
  FR: { label: 'France (FR + 2 chars + 9 digits)', regex: /^FR[A-HJ-NP-Z0-9]{2}\d{9}$/ },
  HR: { label: 'Croatia (HR + 11 digits)', regex: /^HR\d{11}$/ },
  HU: { label: 'Hungary (HU + 8 digits)', regex: /^HU\d{8}$/ },
  IE: { label: 'Ireland (IE + 7 digits + 1-2 chars)', regex: /^IE(?:\d{7}[A-Z]{1,2}|\d[A-Z+*]\d{5}[A-Z])$/ },
  IT: { label: 'Italy (IT + 11 digits)', regex: /^IT\d{11}$/ },
  LT: { label: 'Lithuania (LT + 9 or 12 digits)', regex: /^LT(?:\d{9}|\d{12})$/ },
  LU: { label: 'Luxembourg (LU + 8 digits)', regex: /^LU\d{8}$/ },
  LV: { label: 'Latvia (LV + 11 digits)', regex: /^LV\d{11}$/ },
  MT: { label: 'Malta (MT + 8 digits)', regex: /^MT\d{8}$/ },
  NL: { label: 'Netherlands (NL + 9 digits + B + 2 digits)', regex: /^NL\d{9}B\d{2}$/ },
  PL: { label: 'Poland (PL + 10 digits)', regex: /^PL\d{10}$/ },
  PT: { label: 'Portugal (PT + 9 digits)', regex: /^PT\d{9}$/ },
  RO: { label: 'Romania (RO + 2-10 digits)', regex: /^RO\d{2,10}$/ },
  SE: { label: 'Sweden (SE + 12 digits)', regex: /^SE\d{12}$/ },
  SI: { label: 'Slovenia (SI + 8 digits)', regex: /^SI\d{8}$/ },
  SK: { label: 'Slovakia (SK + 10 digits)', regex: /^SK\d{10}$/ },
  XI: { label: 'Northern Ireland (XI + 9/12 digits or GD/HA)', regex: /^XI(?:\d{9}|\d{12}|(?:GD|HA)\d{3})$/ },
};

export const PHONE_REGION_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'US', label: 'United States (+1)' },
  { value: 'GB', label: 'United Kingdom (+44)' },
  { value: 'IN', label: 'India (+91)' },
  { value: 'DE', label: 'Germany (+49)' },
  { value: 'FR', label: 'France (+33)' },
  { value: 'CA', label: 'Canada (+1)' },
  { value: 'AU', label: 'Australia (+61)' },
  { value: 'SG', label: 'Singapore (+65)' },
  { value: 'JP', label: 'Japan (+81)' },
  { value: 'AE', label: 'UAE (+971)' },
  { value: 'NL', label: 'Netherlands (+31)' },
  { value: 'CH', label: 'Switzerland (+41)' },
  { value: 'BR', label: 'Brazil (+55)' },
  { value: 'MX', label: 'Mexico (+52)' },
  { value: 'INTL', label: 'International (+ prefix required)' },
];

export const EU_VAT_COUNTRY_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'AUTO', label: 'Auto-detect EU country prefix' },
  ...Object.entries(EU_VAT_PATTERNS).map(([code, meta]) => ({
    value: code,
    label: meta.label,
  })),
];

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDays = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= maxDays;
}

function validateEmail(raw: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult {
  const value = raw.trim();
  if (value.length === 0 || value.length > 254) {
    return { valid: false, reason: 'Email length must be between 1 and 254 characters.' };
  }
  const allowPlus = params?.allowPlusAddressing !== false;
  const atIdx = value.indexOf('@');
  if (atIdx <= 0 || atIdx !== value.lastIndexOf('@')) {
    return { valid: false, reason: 'Email must contain exactly one "@" separating local and domain parts.' };
  }
  const local = value.slice(0, atIdx);
  const domain = value.slice(atIdx + 1);
  if (local.length > 64) {
    return { valid: false, reason: 'Email local part exceeds 64 characters.' };
  }
  if (!allowPlus && local.includes('+')) {
    return { valid: false, reason: 'Plus-addressing ("+") is disallowed by rule settings.' };
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { valid: false, reason: 'Email local part contains invalid dot placement.' };
  }
  if (!/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) {
    return { valid: false, reason: 'Email local part contains invalid characters.' };
  }
  if (domain.length < 3 || domain.length > 253 || domain.includes('..') || !domain.includes('.')) {
    return { valid: false, reason: 'Email domain must contain a valid domain name and TLD.' };
  }
  const labels = domain.split('.');
  for (const label of labels) {
    if (
      label.length === 0 ||
      label.length > 63 ||
      label.startsWith('-') ||
      label.endsWith('-') ||
      !/^[A-Za-z0-9-]+$/.test(label)
    ) {
      return { valid: false, reason: `Invalid domain label "${label}" in email address.` };
    }
  }
  const tld = labels[labels.length - 1]!;
  if (tld.length < 2 || /^\d+$/.test(tld)) {
    return { valid: false, reason: 'Email top-level domain must be at least 2 non-numeric characters.' };
  }
  return { valid: true };
}

function validateUrl(raw: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult {
  const value = raw.trim();
  if (value.length === 0 || /\s/.test(value)) {
    return { valid: false, reason: 'URL cannot be blank or contain whitespace.' };
  }
  const requireHttps = params?.requireHttps === true;
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):\/\/([^/?#]+)(?:[/?#].*)?$/.exec(value);
  if (!schemeMatch) {
    return { valid: false, reason: 'URL must include scheme and host (for example https://example.com).' };
  }
  const scheme = schemeMatch[1]!.toLowerCase();
  if (requireHttps && scheme !== 'https') {
    return { valid: false, reason: 'URL must use the https:// scheme.' };
  }
  if (!requireHttps && scheme !== 'http' && scheme !== 'https') {
    return { valid: false, reason: `Unsupported URL scheme "${scheme}". Expected http or https.` };
  }
  const authority = schemeMatch[2]!;
  if (authority.includes('@')) {
    return { valid: false, reason: 'URL authority must not contain embedded userinfo.' };
  }
  let host = authority;
  const colonIdx = authority.lastIndexOf(':');
  if (colonIdx !== -1 && !authority.startsWith('[')) {
    host = authority.slice(0, colonIdx);
    const portStr = authority.slice(colonIdx + 1);
    if (!/^\d{1,5}$/.test(portStr)) {
      return { valid: false, reason: 'URL port must be numeric.' };
    }
    const port = Number(portStr);
    if (port < 1 || port > 65535) {
      return { valid: false, reason: 'URL port must be between 1 and 65535.' };
    }
  }
  if (host.length === 0 || host.length > 253) {
    return { valid: false, reason: 'URL host is empty or too long.' };
  }
  if (host === 'localhost') {
    return { valid: true };
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const octetsOk = ipv4Match.slice(1).every((o) => Number(o) >= 0 && Number(o) <= 255);
    return octetsOk
      ? { valid: true }
      : { valid: false, reason: 'URL IPv4 octet exceeds 255.' };
  }
  if (!host.includes('.') || host.includes('..')) {
    return { valid: false, reason: 'URL host must be a valid domain name.' };
  }
  const labels = host.split('.');
  for (const lbl of labels) {
    if (
      lbl.length === 0 ||
      lbl.length > 63 ||
      lbl.startsWith('-') ||
      lbl.endsWith('-') ||
      !/^[A-Za-z0-9-]+$/.test(lbl)
    ) {
      return { valid: false, reason: `Invalid URL host segment "${lbl}".` };
    }
  }
  const tld = labels[labels.length - 1]!;
  if (tld.length < 2 || /^\d+$/.test(tld)) {
    return { valid: false, reason: 'URL top-level domain must be at least 2 non-numeric characters.' };
  }
  return { valid: true };
}

function validateIsoDate(raw: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult {
  const value = raw.trim();
  const allowTimestamp = params?.allowTimestamp === true;
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (dateOnly) {
    const y = Number(dateOnly[1]);
    const m = Number(dateOnly[2]);
    const d = Number(dateOnly[3]);
    if (!isValidCalendarDate(y, m, d)) {
      return { valid: false, reason: `Calendar date "${value}" does not exist.` };
    }
    return { valid: true };
  }
  if (allowTimestamp) {
    const tsMatch =
      /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.exec(
        value,
      );
    if (tsMatch) {
      const y = Number(tsMatch[1]);
      const m = Number(tsMatch[2]);
      const d = Number(tsMatch[3]);
      const hh = Number(tsMatch[4]);
      const mm = Number(tsMatch[5]);
      const ss = Number(tsMatch[6]);
      if (!isValidCalendarDate(y, m, d)) {
        return { valid: false, reason: `Calendar date in "${value}" does not exist.` };
      }
      if (hh > 23 || mm > 59 || ss > 59) {
        return { valid: false, reason: `Invalid time component in "${value}".` };
      }
      return { valid: true };
    }
  }
  return {
    valid: false,
    reason: allowTimestamp
      ? 'Expected ISO 8601 date (YYYY-MM-DD) or UTC/offset timestamp.'
      : 'Expected strict ISO date in YYYY-MM-DD format.',
  };
}

function validatePhone(raw: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult {
  const value = raw.trim();
  const regionRaw = typeof params?.region === 'string' ? params.region.trim().toUpperCase() : '';
  if (!regionRaw) {
    return {
      valid: false,
      reason: 'Phone validation requires an explicit region code parameter (or INTL).',
    };
  }
  if (regionRaw === 'INTL') {
    if (!value.startsWith('+')) {
      return { valid: false, reason: 'International phone numbers must start with "+" country prefix.' };
    }
    const parsed = parsePhoneNumberFromString(value);
    if (!parsed || !parsed.isValid()) {
      return { valid: false, reason: `"${value}" is not a valid international phone number.` };
    }
    return { valid: true };
  }
  const parsed = parsePhoneNumberFromString(value, regionRaw as CountryCode);
  if (!parsed || !parsed.isValid()) {
    return { valid: false, reason: `"${value}" does not match valid ${regionRaw} phone number structure.` };
  }
  return { valid: true };
}

function validateIban(raw: string): FormatPackValidationResult {
  const compact = raw.replace(/[\s-]+/g, '').toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) {
    return { valid: false, reason: 'IBAN must begin with a 2-letter country code, 2 check digits, and 11–30 alphanumeric characters.' };
  }
  const country = compact.slice(0, 2);
  const expectedLen = IBAN_LENGTH_BY_COUNTRY[country];
  if (expectedLen !== undefined && compact.length !== expectedLen) {
    return {
      valid: false,
      reason: `IBAN for country "${country}" must be ${expectedLen} characters (got ${compact.length}).`,
    };
  }
  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i += 1) {
    const ch = rearranged.charCodeAt(i);
    if (ch >= 48 && ch <= 57) {
      remainder = (remainder * 10 + (ch - 48)) % 97;
    } else {
      const val = ch - 55; // A=65 -> 10 .. Z=90 -> 35
      remainder = (remainder * 100 + val) % 97;
    }
  }
  if (remainder !== 1) {
    return { valid: false, reason: 'IBAN mod-97 checksum failed.' };
  }
  return { valid: true };
}

function validateGstin(raw: string): FormatPackValidationResult {
  const value = raw.trim().toUpperCase();
  const match = /^(\d{2})([A-Z]{5}\d{4}[A-Z])([1-9A-Z])Z([0-9A-Z])$/.exec(value);
  if (!match) {
    return {
      valid: false,
      reason: 'GSTIN must be 15 characters matching Indian state + PAN + entity + Z + check character.',
    };
  }
  const stateCode = match[1]!;
  if (!GSTIN_VALID_STATES.has(stateCode)) {
    return { valid: false, reason: `Invalid GSTIN state code "${stateCode}".` };
  }
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const codePoint = GSTIN_CODE_CHARS.indexOf(value[i]!);
    if (codePoint < 0) {
      return { valid: false, reason: `Invalid character "${value[i]}" in GSTIN.` };
    }
    const factor = i % 2 === 0 ? 1 : 2;
    const prod = codePoint * factor;
    sum += Math.floor(prod / 36) + (prod % 36);
  }
  const checkIdx = (36 - (sum % 36)) % 36;
  const expectedCheck = GSTIN_CODE_CHARS[checkIdx]!;
  if (value[14] !== expectedCheck) {
    return {
      valid: false,
      reason: `GSTIN checksum mismatch (expected "${expectedCheck}", found "${value[14]}").`,
    };
  }
  return { valid: true };
}

function validatePan(raw: string): FormatPackValidationResult {
  const value = raw.trim().toUpperCase();
  if (value.length !== 10) {
    return { valid: false, reason: `PAN must be exactly 10 characters (got ${value.length}).` };
  }
  if (!/^[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]$/.test(value)) {
    return {
      valid: false,
      reason: 'PAN must match 5 letters (4th char entity code A/B/C/F/G/H/L/J/P/T) + 4 digits + 1 letter.',
    };
  }
  return { valid: true };
}

function validateEuVat(raw: string, params?: Readonly<Record<string, unknown>>): FormatPackValidationResult {
  const value = raw.replace(/[\s.-]+/g, '').toUpperCase();
  if (value.length < 4) {
    return { valid: false, reason: 'EU VAT number is too short.' };
  }
  const countryParam =
    typeof params?.country === 'string' && params.country.trim().length > 0
      ? params.country.trim().toUpperCase()
      : 'AUTO';

  const prefix = value.slice(0, 2);
  const resolvedCountry = countryParam === 'AUTO' ? (prefix === 'GR' ? 'EL' : prefix) : countryParam;
  const spec = EU_VAT_PATTERNS[resolvedCountry];
  if (!spec) {
    return {
      valid: false,
      reason: `Unsupported or unrecognized EU VAT country code "${resolvedCountry}".`,
    };
  }
  if (countryParam !== 'AUTO' && prefix !== countryParam && !(countryParam === 'EL' && prefix === 'GR')) {
    return {
      valid: false,
      reason: `VAT prefix "${prefix}" does not match selected country "${countryParam}".`,
    };
  }
  if (!spec.regex.test(value)) {
    return {
      valid: false,
      reason: `"${value}" does not match ${spec.label} VAT format.`,
    };
  }
  return { valid: true };
}

export const FORMAT_PACKS: Readonly<Record<FormatPackId, FormatPack>> = {
  email: {
    id: 'email',
    label: 'Email address',
    description: 'Validates RFC-5322 practical email syntax (local@domain.tld).',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [
      {
        key: 'allowPlusAddressing',
        label: 'Allow "+" sub-addressing',
        type: 'boolean',
        defaultValue: true,
      },
    ],
    validate: validateEmail,
  },
  url: {
    id: 'url',
    label: 'Web URL',
    description: 'Validates HTTP/HTTPS URL structure, host, and optional port.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [
      {
        key: 'requireHttps',
        label: 'Require https:// only',
        type: 'boolean',
        defaultValue: false,
      },
    ],
    validate: validateUrl,
  },
  'iso-date': {
    id: 'iso-date',
    label: 'ISO 8601 date',
    description: 'Validates strict YYYY-MM-DD calendar dates including leap-year bounds.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [
      {
        key: 'allowTimestamp',
        label: 'Allow ISO-8601 timestamps (THH:mm:ssZ)',
        type: 'boolean',
        defaultValue: false,
      },
    ],
    validate: validateIsoDate,
  },
  phone: {
    id: 'phone',
    label: 'Phone number',
    description: 'Validates phone numbering syntax using libphonenumber-js minimal metadata with an explicit region.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [
      {
        key: 'region',
        label: 'Default region',
        type: 'select',
        required: true,
        options: PHONE_REGION_OPTIONS,
        defaultValue: 'US',
        helpText: 'Explicit country context required for national numbers without + prefix.',
      },
    ],
    validate: validatePhone,
  },
  iban: {
    id: 'iban',
    label: 'IBAN (mod-97)',
    description: 'Validates country-specific IBAN length and ISO-13616 mod-97 checksum.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [],
    validate: validateIban,
  },
  gstin: {
    id: 'gstin',
    label: 'India GSTIN (checksum)',
    description: 'Validates 15-character Indian GSTIN structure, state code, and base-36 checksum.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [],
    validate: validateGstin,
  },
  pan: {
    id: 'pan',
    label: 'India PAN structure',
    description: 'Validates 10-character Indian PAN layout and entity-type code.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [],
    validate: validatePan,
  },
  'eu-vat': {
    id: 'eu-vat',
    label: 'EU VAT structure',
    description: 'Validates EU member state VAT prefix and country-specific structural pattern.',
    checkNotice: FORMAT_CHECK_DISCLAIMER,
    params: [
      {
        key: 'country',
        label: 'Country rule',
        type: 'select',
        options: EU_VAT_COUNTRY_OPTIONS,
        defaultValue: 'AUTO',
      },
    ],
    validate: validateEuVat,
  },
};

export const FORMAT_PACK_LIST: readonly FormatPack[] = Object.values(FORMAT_PACKS);

export function getFormatPack(id: FormatPackId): FormatPack {
  return FORMAT_PACKS[id];
}
