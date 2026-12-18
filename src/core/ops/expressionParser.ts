import Decimal from 'decimal.js';
import { standardizeDateCell } from '../../engine/cleaning/operations';
import { parseExactDecimal } from '../model/decimal';
import type { CoreCell } from '../model/types';

export const MAX_EXPRESSION_LENGTH = 1024;
export const MAX_AST_DEPTH = 48;

export type ExpressionParseErrorCode =
  | 'EMPTY_EXPRESSION'
  | 'EXPRESSION_TOO_LONG'
  | 'DEPTH_LIMIT_EXCEEDED'
  | 'UNTERMINATED_STRING'
  | 'UNTERMINATED_COLUMN_REF'
  | 'UNEXPECTED_CHARACTER'
  | 'UNEXPECTED_TOKEN'
  | 'UNKNOWN_FUNCTION'
  | 'ARITY_MISMATCH'
  | 'UNKNOWN_COLUMN';

export class ExpressionParseError extends Error {
  public readonly code: ExpressionParseErrorCode;
  public readonly position: number;
  public readonly length: number;

  constructor(params: {
    code: ExpressionParseErrorCode;
    message: string;
    position: number;
    length?: number;
  }) {
    super(params.message);
    this.name = 'ExpressionParseError';
    this.code = params.code;
    this.position = Math.max(0, params.position);
    this.length = Math.max(1, params.length ?? 1);
  }
}

export type TokenKind =
  | 'NUMBER'
  | 'STRING'
  | 'BOOLEAN'
  | 'NULL'
  | 'IDENT'
  | 'COLUMN'
  | 'OP'
  | 'LPAREN'
  | 'RPAREN'
  | 'COMMA'
  | 'EOF';

export interface Token {
  readonly kind: TokenKind;
  readonly value: string;
  readonly pos: number;
  readonly len: number;
}

export type ExprNode =
  | { kind: 'literal'; value: CoreCell; pos: number; len: number }
  | { kind: 'column'; name: string; pos: number; len: number }
  | { kind: 'unary'; op: '-' | '+' | 'NOT'; operand: ExprNode; pos: number; len: number }
  | {
      kind: 'binary';
      op:
        | '+'
        | '-'
        | '*'
        | '/'
        | '%'
        | '&'
        | '='
        | '!='
        | '<'
        | '<='
        | '>'
        | '>='
        | 'AND'
        | 'OR';
      left: ExprNode;
      right: ExprNode;
      pos: number;
      len: number;
    }
  | { kind: 'call'; name: string; args: readonly ExprNode[]; pos: number; len: number };

const FUNCTION_ARITY: Readonly<Record<string, { min: number; max: number }>> = {
  IF: { min: 3, max: 3 },
  CONCAT: { min: 1, max: 32 },
  LEFT: { min: 2, max: 2 },
  RIGHT: { min: 2, max: 2 },
  MID: { min: 2, max: 3 },
  LEN: { min: 1, max: 1 },
  UPPER: { min: 1, max: 1 },
  LOWER: { min: 1, max: 1 },
  TRIM: { min: 1, max: 1 },
  ROUND: { min: 1, max: 2 },
  ABS: { min: 1, max: 1 },
  COALESCE: { min: 1, max: 32 },
  ISBLANK: { min: 1, max: 1 },
  DAYS_BETWEEN: { min: 2, max: 2 },
  FORMAT_DATE: { min: 2, max: 3 },
};

export function tokenizeExpression(source: string): Token[] {
  if (source.length > MAX_EXPRESSION_LENGTH) {
    throw new ExpressionParseError({
      code: 'EXPRESSION_TOO_LONG',
      message: `Formula exceeds the ${MAX_EXPRESSION_LENGTH}-character limit.`,
      position: MAX_EXPRESSION_LENGTH,
      length: source.length - MAX_EXPRESSION_LENGTH,
    });
  }

  const tokens: Token[] = [];
  let i = 0;

  while (i < source.length) {
    const ch = source[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Column bracket ref: [Column Name]
    if (ch === '[') {
      const start = i;
      i += 1;
      let colName = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i]!;
        if (c === '\\' && i + 1 < source.length && (source[i + 1] === ']' || source[i + 1] === '\\')) {
          colName += source[i + 1]!;
          i += 2;
          continue;
        }
        if (c === ']') {
          closed = true;
          i += 1;
          break;
        }
        colName += c;
        i += 1;
      }
      if (!closed) {
        throw new ExpressionParseError({
          code: 'UNTERMINATED_COLUMN_REF',
          message: 'Column reference is missing a closing "]" bracket.',
          position: start,
          length: source.length - start,
        });
      }
      if (colName.trim().length === 0) {
        throw new ExpressionParseError({
          code: 'UNKNOWN_COLUMN',
          message: 'Empty column bracket reference "[]".',
          position: start,
          length: i - start,
        });
      }
      tokens.push({ kind: 'COLUMN', value: colName.trim(), pos: start, len: i - start });
      continue;
    }

    // String literal "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let out = '';
      let closed = false;
      while (i < source.length) {
        const c = source[i]!;
        if (c === '\\' && i + 1 < source.length) {
          const next = source[i + 1]!;
          if (next === 'n') out += '\n';
          else if (next === 't') out += '\t';
          else out += next;
          i += 2;
          continue;
        }
        if (c === quote) {
          closed = true;
          i += 1;
          break;
        }
        out += c;
        i += 1;
      }
      if (!closed) {
        throw new ExpressionParseError({
          code: 'UNTERMINATED_STRING',
          message: `Text literal starting at character ${start + 1} is missing a closing ${quote}.`,
          position: start,
          length: source.length - start,
        });
      }
      tokens.push({ kind: 'STRING', value: out, pos: start, len: i - start });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && i + 1 < source.length && /[0-9]/.test(source[i + 1]!))) {
      const start = i;
      let seenDot = ch === '.';
      i += 1;
      while (i < source.length) {
        const c = source[i]!;
        if (/[0-9]/.test(c)) {
          i += 1;
        } else if (c === '.' && !seenDot) {
          seenDot = true;
          i += 1;
        } else {
          break;
        }
      }
      const raw = source.slice(start, i);
      tokens.push({ kind: 'NUMBER', value: raw, pos: start, len: i - start });
      continue;
    }

    // Punctuation
    if (ch === '(') {
      tokens.push({ kind: 'LPAREN', value: '(', pos: i, len: 1 });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ kind: 'RPAREN', value: ')', pos: i, len: 1 });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ kind: 'COMMA', value: ',', pos: i, len: 1 });
      i += 1;
      continue;
    }

    // Two-char operators
    const two = source.slice(i, i + 2);
    if (two === '==' || two === '!=' || two === '<>' || two === '<=' || two === '>=' || two === '&&' || two === '||') {
      const mapped =
        two === '==' ? '=' : two === '<>' ? '!=' : two === '&&' ? 'AND' : two === '||' ? 'OR' : two;
      tokens.push({ kind: 'OP', value: mapped, pos: i, len: 2 });
      i += 2;
      continue;
    }

    // Single-char operators
    if ('+-*/%&=< >!'.includes(ch) && ch !== ' ') {
      const mapped = ch === '!' ? 'NOT' : ch;
      tokens.push({ kind: 'OP', value: mapped, pos: i, len: 1 });
      i += 1;
      continue;
    }

    // Identifier or keyword
    if (/[\p{L}_]/u.test(ch)) {
      const start = i;
      i += 1;
      while (i < source.length && /[\p{L}\p{N}_]/u.test(source[i]!)) {
        i += 1;
      }
      const word = source.slice(start, i);
      const upper = word.toUpperCase();
      if (upper === 'TRUE' || upper === 'FALSE') {
        tokens.push({ kind: 'BOOLEAN', value: upper, pos: start, len: i - start });
      } else if (upper === 'NULL' || upper === 'EMPTY') {
        tokens.push({ kind: 'NULL', value: upper, pos: start, len: i - start });
      } else if (upper === 'AND' || upper === 'OR' || upper === 'NOT') {
        tokens.push({ kind: 'OP', value: upper, pos: start, len: i - start });
      } else {
        tokens.push({ kind: 'IDENT', value: word, pos: start, len: i - start });
      }
      continue;
    }

    throw new ExpressionParseError({
      code: 'UNEXPECTED_CHARACTER',
      message: `Unexpected character "${ch}" at position ${i + 1}.`,
      position: i,
      length: 1,
    });
  }

  tokens.push({ kind: 'EOF', value: '', pos: source.length, len: 0 });
  return tokens;
}

const INFIX_BP: Readonly<Record<string, [number, number]>> = {
  OR: [10, 11],
  AND: [20, 21],
  '=': [30, 31],
  '!=': [30, 31],
  '<': [35, 36],
  '<=': [35, 36],
  '>': [35, 36],
  '>=': [35, 36],
  '&': [40, 41],
  '+': [45, 46],
  '-': [45, 46],
  '*': [55, 56],
  '/': [55, 56],
  '%': [55, 56],
};

class PrattParser {
  private idx = 0;

  constructor(
    private readonly tokens: readonly Token[],
    private readonly knownColumns?: ReadonlySet<string>,
  ) {}

  private peek(): Token {
    return this.tokens[this.idx] ?? this.tokens[this.tokens.length - 1]!;
  }

  private next(): Token {
    const t = this.peek();
    if (this.idx < this.tokens.length - 1) {
      this.idx += 1;
    }
    return t;
  }

  public parse(): ExprNode {
    if (this.peek().kind === 'EOF') {
      throw new ExpressionParseError({
        code: 'EMPTY_EXPRESSION',
        message: 'Enter a formula expression to evaluate.',
        position: 0,
        length: 1,
      });
    }
    const expr = this.parseExpr(0, 1);
    const tail = this.peek();
    if (tail.kind !== 'EOF') {
      throw new ExpressionParseError({
        code: 'UNEXPECTED_TOKEN',
        message: `Unexpected token "${tail.value || tail.kind}" at position ${tail.pos + 1}.`,
        position: tail.pos,
        length: tail.len,
      });
    }
    return expr;
  }

  private parseExpr(minBp: number, depth: number): ExprNode {
    if (depth > MAX_AST_DEPTH) {
      const tok = this.peek();
      throw new ExpressionParseError({
        code: 'DEPTH_LIMIT_EXCEEDED',
        message: `Formula nesting exceeds the maximum depth of ${MAX_AST_DEPTH}.`,
        position: tok.pos,
        length: Math.max(1, tok.len),
      });
    }

    let left = this.parsePrefix(depth);

    while (true) {
      const tok = this.peek();
      if (tok.kind !== 'OP') {
        break;
      }
      const bp = INFIX_BP[tok.value];
      if (!bp) {
        break;
      }
      const [lbp, rbp] = bp;
      if (lbp < minBp) {
        break;
      }
      this.next();
      const right = this.parseExpr(rbp, depth + 1);
      left = {
        kind: 'binary',
        op: tok.value as Extract<ExprNode, { kind: 'binary' }>['op'],
        left,
        right,
        pos: left.pos,
        len: right.pos + right.len - left.pos,
      };
    }

    return left;
  }

  private parsePrefix(depth: number): ExprNode {
    if (depth > MAX_AST_DEPTH) {
      const tok = this.peek();
      throw new ExpressionParseError({
        code: 'DEPTH_LIMIT_EXCEEDED',
        message: `Formula nesting exceeds the maximum depth of ${MAX_AST_DEPTH}.`,
        position: tok.pos,
        length: Math.max(1, tok.len),
      });
    }

    const tok = this.next();

    switch (tok.kind) {
      case 'NUMBER':
        return { kind: 'literal', value: Number(tok.value), pos: tok.pos, len: tok.len };
      case 'STRING':
        return { kind: 'literal', value: tok.value, pos: tok.pos, len: tok.len };
      case 'BOOLEAN':
        return {
          kind: 'literal',
          value: tok.value === 'TRUE',
          pos: tok.pos,
          len: tok.len,
        };
      case 'NULL':
        return { kind: 'literal', value: null, pos: tok.pos, len: tok.len };
      case 'COLUMN': {
        if (this.knownColumns && !this.knownColumns.has(tok.value.toLowerCase())) {
          throw new ExpressionParseError({
            code: 'UNKNOWN_COLUMN',
            message: `Column "[${tok.value}]" does not exist in this table.`,
            position: tok.pos,
            length: tok.len,
          });
        }
        return { kind: 'column', name: tok.value, pos: tok.pos, len: tok.len };
      }
      case 'OP': {
        if (tok.value === '-' || tok.value === '+' || tok.value === 'NOT') {
          const rbp = tok.value === 'NOT' ? 25 : 65;
          const operand = this.parseExpr(rbp, depth + 1);
          return {
            kind: 'unary',
            op: tok.value,
            operand,
            pos: tok.pos,
            len: operand.pos + operand.len - tok.pos,
          };
        }
        throw new ExpressionParseError({
          code: 'UNEXPECTED_TOKEN',
          message: `Operator "${tok.value}" cannot start an expression.`,
          position: tok.pos,
          length: tok.len,
        });
      }
      case 'LPAREN': {
        const inner = this.parseExpr(0, depth + 1);
        const close = this.peek();
        if (close.kind !== 'RPAREN') {
          throw new ExpressionParseError({
            code: 'UNEXPECTED_TOKEN',
            message: 'Missing closing ")" parenthesis.',
            position: tok.pos,
            length: 1,
          });
        }
        this.next();
        return inner;
      }
      case 'IDENT': {
        if (this.peek().kind === 'LPAREN') {
          this.next(); // consume '('
          const fnName = tok.value.toUpperCase();
          const arity = FUNCTION_ARITY[fnName];
          if (!arity) {
            throw new ExpressionParseError({
              code: 'UNKNOWN_FUNCTION',
              message: `Unknown function "${tok.value}". Supported: ${Object.keys(FUNCTION_ARITY).join(', ')}.`,
              position: tok.pos,
              length: tok.len,
            });
          }
          const args: ExprNode[] = [];
          if (this.peek().kind !== 'RPAREN') {
            while (true) {
              args.push(this.parseExpr(0, depth + 1));
              if (this.peek().kind === 'COMMA') {
                this.next();
                continue;
              }
              break;
            }
          }
          const close = this.peek();
          if (close.kind !== 'RPAREN') {
            throw new ExpressionParseError({
              code: 'UNEXPECTED_TOKEN',
              message: `Expected ")" after arguments to ${fnName}(...).`,
              position: close.pos,
              length: Math.max(1, close.len),
            });
          }
          this.next();
          if (args.length < arity.min || args.length > arity.max) {
            const expected =
              arity.min === arity.max ? `${arity.min}` : `${arity.min}..${arity.max}`;
            throw new ExpressionParseError({
              code: 'ARITY_MISMATCH',
              message: `${fnName}() expects ${expected} argument(s), got ${args.length}.`,
              position: tok.pos,
              length: close.pos + close.len - tok.pos,
            });
          }
          return {
            kind: 'call',
            name: fnName,
            args,
            pos: tok.pos,
            len: close.pos + close.len - tok.pos,
          };
        }

        if (this.knownColumns && !this.knownColumns.has(tok.value.toLowerCase())) {
          throw new ExpressionParseError({
            code: 'UNKNOWN_COLUMN',
            message: `Unknown column "${tok.value}". Wrap multi-word headers in brackets like [Column Name].`,
            position: tok.pos,
            length: tok.len,
          });
        }
        return { kind: 'column', name: tok.value, pos: tok.pos, len: tok.len };
      }
      case 'RPAREN':
      case 'COMMA':
      case 'EOF':
      default:
        throw new ExpressionParseError({
          code: 'UNEXPECTED_TOKEN',
          message: `Expected a value, column, or "(" at position ${tok.pos + 1}.`,
          position: tok.pos,
          length: Math.max(1, tok.len),
        });
    }
  }
}

export function parseFormulaExpression(
  expression: string,
  options?: { knownColumnsLower?: ReadonlySet<string> },
): ExprNode {
  const tokens = tokenizeExpression(expression);
  const parser = new PrattParser(tokens, options?.knownColumnsLower);
  return parser.parse();
}

export function collectReferencedColumns(node: ExprNode, out = new Set<string>()): Set<string> {
  switch (node.kind) {
    case 'column':
      out.add(node.name);
      break;
    case 'unary':
      collectReferencedColumns(node.operand, out);
      break;
    case 'binary':
      collectReferencedColumns(node.left, out);
      collectReferencedColumns(node.right, out);
      break;
    case 'call':
      for (const arg of node.args) {
        collectReferencedColumns(arg, out);
      }
      break;
    case 'literal':
      break;
  }
  return out;
}

function toStringValue(cell: CoreCell): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE';
  return String(cell);
}

function toDecimalValue(cell: CoreCell): Decimal | null {
  if (cell === null || cell === undefined || typeof cell === 'boolean') return null;
  if (typeof cell === 'number') {
    return Number.isFinite(cell) ? new Decimal(cell) : null;
  }
  const parsed = parseExactDecimal(cell, { allowCurrency: true });
  return parsed.ok ? parsed.value : null;
}

function toBooleanValue(cell: CoreCell): boolean {
  if (cell === null || cell === undefined) return false;
  if (typeof cell === 'boolean') return cell;
  if (typeof cell === 'number') return cell !== 0 && !Number.isNaN(cell);
  const s = cell.trim().toLowerCase();
  if (s === '' || s === 'false' || s === '0' || s === 'no') return false;
  return true;
}

function decimalToCoreCell(d: Decimal): CoreCell {
  if (!d.isFinite()) return null;
  const fixed = d.toFixed();
  const n = Number(fixed);
  if (Number.isFinite(n) && new Decimal(n).eq(d) && fixed.length <= 15) {
    return n;
  }
  return fixed;
}

function isBlankCell(c: CoreCell): boolean {
  return c === null || c === undefined || (typeof c === 'string' && c.trim().length === 0);
}

function parseDateTimestampUtc(cell: CoreCell): number | null {
  const std = standardizeDateCell(cell, 'auto-strict', 'YYYY-MM-DD');
  if (!std || !std.ok) {
    return null;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(std.value);
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function evaluateFormulaAst(
  node: ExprNode,
  getColumnValue: (columnName: string) => CoreCell,
): CoreCell {
  switch (node.kind) {
    case 'literal':
      return node.value;
    case 'column':
      return getColumnValue(node.name);
    case 'unary': {
      const val = evaluateFormulaAst(node.operand, getColumnValue);
      if (node.op === 'NOT') {
        return !toBooleanValue(val);
      }
      const d = toDecimalValue(val);
      if (!d) return null;
      return decimalToCoreCell(node.op === '-' ? d.neg() : d);
    }
    case 'binary': {
      if (node.op === 'AND') {
        const l = evaluateFormulaAst(node.left, getColumnValue);
        if (!toBooleanValue(l)) return false;
        return toBooleanValue(evaluateFormulaAst(node.right, getColumnValue));
      }
      if (node.op === 'OR') {
        const l = evaluateFormulaAst(node.left, getColumnValue);
        if (toBooleanValue(l)) return true;
        return toBooleanValue(evaluateFormulaAst(node.right, getColumnValue));
      }

      const left = evaluateFormulaAst(node.left, getColumnValue);
      const right = evaluateFormulaAst(node.right, getColumnValue);

      if (node.op === '&') {
        return `${toStringValue(left)}${toStringValue(right)}`;
      }

      if (node.op === '+' || node.op === '-' || node.op === '*' || node.op === '/' || node.op === '%') {
        const dl = toDecimalValue(left);
        const dr = toDecimalValue(right);
        if (!dl || !dr) return null;
        if (node.op === '+') return decimalToCoreCell(dl.plus(dr));
        if (node.op === '-') return decimalToCoreCell(dl.minus(dr));
        if (node.op === '*') return decimalToCoreCell(dl.times(dr));
        if (dr.isZero()) {
          throw new Error('Division by zero');
        }
        if (node.op === '/') return decimalToCoreCell(dl.div(dr));
        return decimalToCoreCell(dl.mod(dr));
      }

      // Comparisons
      const dl = toDecimalValue(left);
      const dr = toDecimalValue(right);
      if (dl && dr) {
        const cmp = dl.cmp(dr);
        if (node.op === '=') return cmp === 0;
        if (node.op === '!=') return cmp !== 0;
        if (node.op === '<') return cmp < 0;
        if (node.op === '<=') return cmp <= 0;
        if (node.op === '>') return cmp > 0;
        return cmp >= 0;
      }

      const sl = toStringValue(left);
      const sr = toStringValue(right);
      if (node.op === '=') return sl === sr;
      if (node.op === '!=') return sl !== sr;
      const cmp = sl.localeCompare(sr);
      if (node.op === '<') return cmp < 0;
      if (node.op === '<=') return cmp <= 0;
      if (node.op === '>') return cmp > 0;
      return cmp >= 0;
    }
    case 'call': {
      const args = node.args;
      switch (node.name) {
        case 'IF': {
          const cond = evaluateFormulaAst(args[0]!, getColumnValue);
          return toBooleanValue(cond)
            ? evaluateFormulaAst(args[1]!, getColumnValue)
            : evaluateFormulaAst(args[2]!, getColumnValue);
        }
        case 'ISBLANK': {
          return isBlankCell(evaluateFormulaAst(args[0]!, getColumnValue));
        }
        case 'COALESCE': {
          for (const a of args) {
            const val = evaluateFormulaAst(a, getColumnValue);
            if (!isBlankCell(val)) return val;
          }
          return null;
        }
        case 'CONCAT':
          return args.map((a) => toStringValue(evaluateFormulaAst(a, getColumnValue))).join('');
        case 'LEFT': {
          const s = toStringValue(evaluateFormulaAst(args[0]!, getColumnValue));
          const nDec = toDecimalValue(evaluateFormulaAst(args[1]!, getColumnValue));
          const n = nDec ? Math.max(0, Math.floor(nDec.toNumber())) : 0;
          return s.slice(0, n);
        }
        case 'RIGHT': {
          const s = toStringValue(evaluateFormulaAst(args[0]!, getColumnValue));
          const nDec = toDecimalValue(evaluateFormulaAst(args[1]!, getColumnValue));
          const n = nDec ? Math.max(0, Math.floor(nDec.toNumber())) : 0;
          return n === 0 ? '' : s.slice(-n);
        }
        case 'MID': {
          const s = toStringValue(evaluateFormulaAst(args[0]!, getColumnValue));
          const startDec = toDecimalValue(evaluateFormulaAst(args[1]!, getColumnValue));
          const start1 = startDec ? Math.max(1, Math.floor(startDec.toNumber())) : 1;
          if (!args[2]) {
            return s.slice(start1 - 1);
          }
          const lenDec = toDecimalValue(evaluateFormulaAst(args[2], getColumnValue));
          const len = lenDec ? Math.max(0, Math.floor(lenDec.toNumber())) : 0;
          return s.slice(start1 - 1, start1 - 1 + len);
        }
        case 'LEN':
          return toStringValue(evaluateFormulaAst(args[0]!, getColumnValue)).length;
        case 'UPPER':
          return toStringValue(evaluateFormulaAst(args[0]!, getColumnValue)).toUpperCase();
        case 'LOWER':
          return toStringValue(evaluateFormulaAst(args[0]!, getColumnValue)).toLowerCase();
        case 'TRIM':
          return toStringValue(evaluateFormulaAst(args[0]!, getColumnValue)).trim();
        case 'ABS': {
          const d = toDecimalValue(evaluateFormulaAst(args[0]!, getColumnValue));
          return d ? decimalToCoreCell(d.abs()) : null;
        }
        case 'ROUND': {
          const d = toDecimalValue(evaluateFormulaAst(args[0]!, getColumnValue));
          if (!d) return null;
          const pDec = args[1] ? toDecimalValue(evaluateFormulaAst(args[1], getColumnValue)) : new Decimal(0);
          const places = pDec ? Math.min(12, Math.max(0, Math.floor(pDec.toNumber()))) : 0;
          return decimalToCoreCell(d.toDecimalPlaces(places, Decimal.ROUND_HALF_UP));
        }
        case 'DAYS_BETWEEN': {
          const t1 = parseDateTimestampUtc(evaluateFormulaAst(args[0]!, getColumnValue));
          const t2 = parseDateTimestampUtc(evaluateFormulaAst(args[1]!, getColumnValue));
          if (t1 === null || t2 === null) return null;
          return Math.round((t2 - t1) / 86_400_000);
        }
        case 'FORMAT_DATE': {
          const val = evaluateFormulaAst(args[0]!, getColumnValue);
          const targetFmtRaw = toStringValue(evaluateFormulaAst(args[1]!, getColumnValue)).trim() || 'YYYY-MM-DD';
          const sourceFmtRaw = args[2]
            ? toStringValue(evaluateFormulaAst(args[2], getColumnValue)).trim()
            : 'auto-strict';
          const validTargets = new Set([
            'YYYY-MM-DD',
            'MM/DD/YYYY',
            'DD/MM/YYYY',
            'DD-MM-YYYY',
            'MM-DD-YYYY',
            'MMM DD, YYYY',
          ]);
          const targetFmt = validTargets.has(targetFmtRaw)
            ? (targetFmtRaw as 'YYYY-MM-DD')
            : 'YYYY-MM-DD';
          const res = standardizeDateCell(
            val,
            (sourceFmtRaw || 'auto-strict') as 'auto-strict',
            targetFmt,
          );
          if (!res) return null;
          if (!res.ok) {
            throw new Error(res.detail);
          }
          return res.value;
        }
        default:
          return null;
      }
    }
  }
}
