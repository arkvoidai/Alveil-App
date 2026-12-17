import Decimal from 'decimal.js';

export interface DecimalMoneyValue {
  readonly kind: 'decimal';
  readonly canonical: string;
  readonly currency?: string;
}

const CURRENCY_PREFIX_RE = /^([$€£¥₹])\s*/;
const CURRENCY_SUFFIX_RE = /\s*(USD|EUR|GBP|INR|JPY|CAD|AUD)$/i;

/**
 * Parses a raw numeric or accounting-formatted string into an exact Decimal
 * without binary floating-point rounding drift.
 */
export function parseExactDecimal(
  input: string | number,
  options?: { allowCurrency?: boolean },
): { ok: true; value: Decimal; currency?: string } | { ok: false; reason: string } {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) {
      return { ok: false, reason: 'Non-finite number' };
    }
    return { ok: true, value: new Decimal(input) };
  }

  let s = input.trim();
  if (s.length === 0) {
    return { ok: false, reason: 'Empty decimal input' };
  }

  let negativeFromParens = false;
  if (/^\(.+\)$/.test(s)) {
    negativeFromParens = true;
    s = s.slice(1, -1).trim();
  }

  let currency: string | undefined;
  if (options?.allowCurrency) {
    const prefix = CURRENCY_PREFIX_RE.exec(s);
    if (prefix) {
      currency = prefix[1];
      s = s.slice(prefix[0].length).trim();
    }
    const suffix = CURRENCY_SUFFIX_RE.exec(s);
    if (suffix) {
      currency = currency ?? suffix[1]!.toUpperCase();
      s = s.slice(0, s.length - suffix[0].length).trim();
    }
    if (!negativeFromParens && /^\(.+\)$/.test(s)) {
      negativeFromParens = true;
      s = s.slice(1, -1).trim();
    }
  }

  // Normalize standard US thousands commas when followed by dot decimal (or pure integer commas)
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) {
    s = s.replace(/,/g, '');
  }

  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(s)) {
    return { ok: false, reason: `Invalid decimal syntax "${input}"` };
  }

  try {
    let dec = new Decimal(s);
    if (negativeFromParens) {
      dec = dec.neg();
    }
    return { ok: true, value: dec, currency };
  } catch {
    return { ok: false, reason: `Failed to parse decimal "${input}"` };
  }
}

export function addExact(a: string | number | Decimal, b: string | number | Decimal): string {
  return new Decimal(a).plus(new Decimal(b)).toFixed();
}

export function subExact(a: string | number | Decimal, b: string | number | Decimal): string {
  return new Decimal(a).minus(new Decimal(b)).toFixed();
}

export function absDiffExact(a: string | number | Decimal, b: string | number | Decimal): string {
  return new Decimal(a).minus(new Decimal(b)).abs().toFixed();
}

export function toFixedExact(value: string | number | Decimal, decimals = 2): string {
  return new Decimal(value).toFixed(decimals);
}

export function compareExact(a: string | number | Decimal, b: string | number | Decimal): -1 | 0 | 1 {
  return new Decimal(a).cmp(new Decimal(b)) as -1 | 0 | 1;
}

export function withinToleranceExact(
  left: string | number | Decimal,
  right: string | number | Decimal,
  toleranceKind: 'absolute' | 'relative',
  toleranceValue: number,
): { matched: boolean; absoluteDelta: string; relativeDelta: string | null } {
  const dLeft = new Decimal(left);
  const dRight = new Decimal(right);
  const absDelta = dLeft.minus(dRight).abs();
  const tol = new Decimal(toleranceValue);

  const absLeft = dLeft.abs();
  const relDelta = absLeft.isZero()
    ? dRight.isZero()
      ? new Decimal(0)
      : null
    : absDelta.div(absLeft);

  if (toleranceKind === 'absolute') {
    return {
      matched: absDelta.lte(tol),
      absoluteDelta: absDelta.toFixed(),
      relativeDelta: relDelta ? relDelta.toFixed() : null,
    };
  }

  // relative
  if (!relDelta) {
    return {
      matched: absDelta.isZero(),
      absoluteDelta: absDelta.toFixed(),
      relativeDelta: null,
    };
  }
  return {
    matched: relDelta.lte(tol),
    absoluteDelta: absDelta.toFixed(),
    relativeDelta: relDelta.toFixed(),
  };
}

export function makeDecimalMoney(
  input: string | number,
  currency?: string,
): DecimalMoneyValue {
  const parsed = parseExactDecimal(input, { allowCurrency: true });
  if (!parsed.ok) {
    throw new Error(parsed.reason);
  }
  return {
    kind: 'decimal',
    canonical: parsed.value.toFixed(),
    currency: currency ?? parsed.currency,
  };
}
