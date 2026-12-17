export interface SafeRegexCompileResult {
  ok: true;
  regex: RegExp;
}

export interface SafeRegexCompileError {
  ok: false;
  reason: string;
}

const MAX_PATTERN_LENGTH = 240;
const MAX_CELL_EVAL_LENGTH = 50_000;
const MAX_TIME_BUDGET_MS = 1_500;

/**
 * Screens regex patterns for ReDoS / catastrophic backtracking constructs before compiling.
 * Never throws uncaught syntax errors and rejects nested quantifiers.
 */
export function compileSafeRegex(
  pattern: string,
  flags = 'g',
): SafeRegexCompileResult | SafeRegexCompileError {
  if (pattern.length === 0) {
    return { ok: false, reason: 'Regular expression pattern cannot be empty.' };
  }
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return {
      ok: false,
      reason: `Pattern exceeds the ${MAX_PATTERN_LENGTH}-character safety limit.`,
    };
  }

  // Reject nested quantifiers such as (a+)+, (.*)*, (\d+)*, (a|b+)+
  const nestedQuantifier = /\([^)]*[+*{][^)]*\)\s*[+*{]/;
  if (nestedQuantifier.test(pattern)) {
    return {
      ok: false,
      reason:
        'Pattern contains nested quantifiers (e.g. (a+)+), which can cause exponential backtracking.',
    };
  }

  // Reject consecutive unbounded wildcards .*.* or .+.+
  if (/\.\*[^)]*\.\*|\.\+[^)]*\.\+/.test(pattern)) {
    return {
      ok: false,
      reason: 'Pattern contains multiple chained wildcards that may stall execution.',
    };
  }

  // Reject backreferences which can induce exponential matching
  if (/\\[1-9]/.test(pattern)) {
    return {
      ok: false,
      reason: 'Backreferences (\\1..\\9) are disallowed in safe cleaning patterns.',
    };
  }

  const normalizedFlags = Array.from(
    new Set(flags.replace(/[^gimsuy]/g, '').split('')),
  ).join('');

  try {
    const regex = new RegExp(pattern, normalizedFlags);
    return { ok: true, regex };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Invalid regular expression syntax.',
    };
  }
}

export interface RegexExecutionGuard {
  checkBudget: (input: string) => void;
}

export function createRegexExecutionGuard(
  budgetMs = MAX_TIME_BUDGET_MS,
): RegexExecutionGuard {
  const startedAt = Date.now();
  let calls = 0;

  return {
    checkBudget(input: string) {
      if (input.length > MAX_CELL_EVAL_LENGTH) {
        throw new Error(
          `Cell length (${input.length.toLocaleString()} chars) exceeds the ${MAX_CELL_EVAL_LENGTH.toLocaleString()}-char regex safety cap.`,
        );
      }
      calls += 1;
      if (calls % 500 === 0 && Date.now() - startedAt > budgetMs) {
        throw new Error(
          `Regular expression evaluation exceeded the ${budgetMs}ms worker timeout.`,
        );
      }
    },
  };
}
