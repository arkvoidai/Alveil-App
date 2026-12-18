import { z } from 'zod';
import { standardizeDateCell } from '../../engine/cleaning/operations';
import { compileSafeRegex } from '../../engine/cleaning/safeRegex';
import type { OperationDefinition, OperationOutputs, OperationPlan, OperationPreview } from '../engine/Operation';
import { parseExactDecimal } from '../model/decimal';
import { createSingleParentMappedLineage } from '../model/Lineage';
import { PlatformError, type CoreCell } from '../model/types';
import {
  collectReferencedColumns,
  evaluateFormulaAst,
  parseFormulaExpression,
  type ExprNode,
} from '../ops/expressionParser';
import {
  buildDerivedDatasetVersion,
  isCellBlank,
  requireColumnOnDataset,
  requireDatasetInput,
  sliceDatasetVersionForPreview,
} from '../ops/shared';
import { FORMAT_CHECK_DISCLAIMER, getFormatPack } from './formatPacks';
import {
  ValidationRuleSchema,
  type ValidationFixHint,
  type ValidationIssueRecord,
  type ValidationReport,
  type ValidationRule,
  type ValidationRuleSummary,
} from './types';

export const ValidateRulesConfigSchema = z.object({
  profileId: z.string().optional(),
  profileName: z.string().optional(),
  passMode: z.enum(['no-errors', 'no-issues']).default('no-issues'),
  rules: z.array(ValidationRuleSchema).min(1),
  maxRecordedIssues: z.number().int().min(100).max(200_000).default(50_000),
});

export type ValidateRulesConfig = z.infer<typeof ValidateRulesConfigSchema>;

function cellToDisplay(cell: CoreCell): string {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'boolean') return cell ? 'TRUE' : 'FALSE';
  return String(cell);
}

function parseDateComparableUtc(
  cell: CoreCell,
  sourceFormat:
    | 'auto-strict'
    | 'YYYY-MM-DD'
    | 'MM/DD/YYYY'
    | 'DD/MM/YYYY'
    | 'DD-MM-YYYY'
    | 'MM-DD-YYYY'
    | 'MMM DD, YYYY'
    | 'EXCEL_SERIAL' = 'auto-strict',
): { ok: true; utcMs: number; iso: string } | { ok: false; detail: string } {
  const res = standardizeDateCell(cell, sourceFormat, 'YYYY-MM-DD');
  if (!res) {
    return { ok: false, detail: 'Blank date value.' };
  }
  if (!res.ok) {
    return { ok: false, detail: res.detail };
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(res.value);
  if (!m) {
    return { ok: false, detail: `Unrecognized date "${cellToDisplay(cell)}".` };
  }
  return {
    ok: true,
    utcMs: Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])),
    iso: res.value,
  };
}

function resolveColumnOptional(
  dataset: Parameters<typeof requireColumnOnDataset>[0],
  columnIdOrName: string,
) {
  return (
    dataset.schema.find((c) => c.id === columnIdOrName) ??
    dataset.schema.find(
      (c) => c.displayName.toLowerCase() === columnIdOrName.trim().toLowerCase(),
    ) ??
    null
  );
}

function buildWhitespaceFixHint(columnId: string, rawStr: string): ValidationFixHint | undefined {
  if (rawStr !== rawStr.trim()) {
    return {
      operationId: 'prepare.trim',
      targetColumnIds: [columnId],
      config: { mode: 'both' },
      label: 'Trim leading/trailing spaces',
    };
  }
  if (/\s{2,}/.test(rawStr)) {
    return {
      operationId: 'prepare.collapse-whitespace',
      targetColumnIds: [columnId],
      config: { collapseNewlines: false },
      label: 'Collapse repeated spaces',
    };
  }
  return undefined;
}

function buildRuleReportDataset(params: {
  id: string;
  parentVersionId: string;
  rootVersionId: string;
  runId: string;
  label: string;
  origin: Parameters<typeof buildDerivedDatasetVersion>[0]['origin'];
  createdAt: number;
  issues: readonly ValidationIssueRecord[];
}) {
  const rowCount = params.issues.length;
  const colRule: CoreCell[] = new Array(rowCount);
  const colSeverity: CoreCell[] = new Array(rowCount);
  const colColumn: CoreCell[] = new Array(rowCount);
  const colSourceRow: CoreCell[] = new Array(rowCount);
  const colOrig: CoreCell[] = new Array(rowCount);
  const colReason: CoreCell[] = new Array(rowCount);
  const colAction: CoreCell[] = new Array(rowCount);
  const lineageIndices: number[] = new Array(rowCount);

  for (let i = 0; i < rowCount; i += 1) {
    const iss = params.issues[i]!;
    colRule[i] = iss.ruleName;
    colSeverity[i] = iss.severity;
    colColumn[i] = iss.columnName;
    colSourceRow[i] = iss.sourceRowNumber;
    colOrig[i] = iss.originalValue;
    colReason[i] = iss.reason;
    colAction[i] = iss.suggestedAction;
    lineageIndices[i] = iss.rowIndex;
  }

  return buildDerivedDatasetVersion({
    id: params.id,
    parentIds: [params.parentVersionId],
    rootVersionId: params.rootVersionId,
    operationRunId: params.runId,
    label: params.label,
    origin: params.origin,
    createdAt: params.createdAt,
    rowCount,
    lineage: createSingleParentMappedLineage(params.parentVersionId, lineageIndices),
    columns: [
      { id: 'rule', originalName: 'Rule', displayName: 'Rule', inferredType: 'string', raw: colRule },
      { id: 'severity', originalName: 'Severity', displayName: 'Severity', inferredType: 'string', raw: colSeverity },
      { id: 'column', originalName: 'Column', displayName: 'Column', inferredType: 'string', raw: colColumn },
      { id: 'source_row', originalName: 'Source Row', displayName: 'Source Row', inferredType: 'integer', raw: colSourceRow },
      { id: 'original_value', originalName: 'Original Value', displayName: 'Original Value', inferredType: 'string', raw: colOrig },
      { id: 'reason', originalName: 'Reason', displayName: 'Reason', inferredType: 'string', raw: colReason },
      { id: 'suggested_action', originalName: 'Suggested Action', displayName: 'Suggested Action', inferredType: 'string', raw: colAction },
    ],
  });
}

function subsetDatasetByIndices(params: {
  source: Parameters<typeof requireDatasetInput>[0][string];
  indices: readonly number[];
  id: string;
  runId: string;
  label: string;
  createdAt: number;
}) {
  const { source, indices } = params;
  const rowCount = indices.length;
  const columns = source.schema.map((col) => {
    const raw: CoreCell[] = new Array(rowCount);
    for (let i = 0; i < rowCount; i += 1) {
      raw[i] = source.getCell(col.id, indices[i]!);
    }
    return {
      id: col.id,
      originalName: col.originalName,
      displayName: col.displayName,
      inferredType: col.inferredType,
      confirmedType: col.confirmedType,
      raw,
    };
  });

  return buildDerivedDatasetVersion({
    id: params.id,
    parentIds: [source.id],
    rootVersionId: source.rootVersionId,
    operationRunId: params.runId,
    label: params.label,
    origin: source.origin,
    createdAt: params.createdAt,
    rowCount,
    lineage: createSingleParentMappedLineage(source.id, indices),
    columns,
  });
}

export const validateRulesOperation: OperationDefinition<ValidateRulesConfig> = {
  id: 'validate.rules',
  version: '1.0.0',
  category: 'check',
  title: 'Validate rules & format packs',
  description:
    'Evaluates deterministic field, cross-field, uniqueness, referential, expression, and format-pack rules with full row lineage.',
  configSchema: ValidateRulesConfigSchema as z.ZodType<ValidateRulesConfig>,

  explain(cfg) {
    const active = cfg.rules.filter((r) => r.enabled).length;
    return `Check ${active} active validation rule(s) (${cfg.passMode === 'no-errors' ? 'split on errors' : 'split on any issue'}).`;
  },

  plan(inputs, cfg): OperationPlan {
    const ds = requireDatasetInput(inputs, 'dataset', 'Validate rules');
    return {
      estimatedOutputRows: ds.rowCount,
      estimatedMemoryBytes: ds.estimateMemoryBytes() * 2 + 512 * 1024,
      warnings: [],
      metadata: {
        ruleCount: cfg.rules.filter((r) => r.enabled).length,
      },
    };
  },

  preview(inputs, cfg, ctx): OperationPreview {
    const ds = requireDatasetInput(inputs, 'dataset', 'Validate rules');
    const previewInput = sliceDatasetVersionForPreview(ds, 50);
    const out = validateRulesOperation.execute(
      { ...inputs, dataset: previewInput },
      { ...cfg, maxRecordedIssues: 1000 },
      ctx,
    ) as OperationOutputs;
    return {
      previewDataset: out.versions?.['report'],
      totalOutputRows: out.stats?.totalIssueCount ?? 0,
      warnings: [],
      summary: out.summary ?? 'Validation preview ready.',
      report: out.report,
    };
  },

  execute(inputs, cfg, ctx): OperationOutputs {
    const t0 = Date.now();
    ctx.assertNotAborted();
    const ds = requireDatasetInput(inputs, 'dataset', 'Validate rules');
    ctx.assertMemoryBudget(ds.estimateMemoryBytes() * 2, 'validation split');

    const activeRules = cfg.rules.filter((r) => r.enabled);
    if (activeRules.length === 0) {
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'No enabled validation rules',
        whatHappened: 'At least one enabled validation rule is required to run Check.',
        whatIsUntouched: 'Workspace tables were not modified.',
        nextStep: 'Enable or add at least one rule before running validation.',
      });
    }

    const rowCount = ds.rowCount;
    const headerOffset = ds.origin.headerRowIndex >= 0 ? ds.origin.headerRowIndex + 1 : 0;

    // Pre-compile rule metadata outside the row loop for 100k x 20 throughput
    interface PreparedRule {
      rule: ValidationRule;
      columnId: string;
      columnLabel: string;
      colIds?: string[];
      rightColumnId?: string;
      rightColumnLabel?: string;
      regex?: RegExp;
      allowedSet?: Set<string>;
      minDateUtc?: number;
      maxDateUtc?: number;
      refSet?: Set<string>;
      exprAst?: ExprNode;
      colNameMapLower?: Map<string, string>;
      uniqueSeen?: Map<string, number[]>;
      evaluatedCount: number;
      failedRows: Set<number>;
      columnKeyForPassRate: string;
    }

    const prepared: PreparedRule[] = [];
    for (const rule of activeRules) {
      switch (rule.type) {
        case 'required':
        case 'numeric-range':
        case 'text-length':
        case 'format-pack': {
          const col = requireColumnOnDataset(ds, rule.columnId, `Rule "${rule.name}"`);
          prepared.push({
            rule,
            columnId: col.id,
            columnLabel: col.displayName,
            columnKeyForPassRate: col.id,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'regex': {
          const col = requireColumnOnDataset(ds, rule.columnId, `Rule "${rule.name}"`);
          const safeFlags = rule.flags.replace(/g/g, '');
          const compiled = compileSafeRegex(rule.pattern, safeFlags);
          if (!compiled.ok) {
            throw new PlatformError({
              code: 'INVALID_REGEX',
              title: 'Invalid or unsafe regular expression',
              whatHappened: `Rule "${rule.name}" was rejected: ${compiled.reason}`,
              whatIsUntouched: 'No validation run was recorded.',
              nextStep: 'Simplify the regex pattern (no nested quantifiers or backreferences) and try again.',
            });
          }
          prepared.push({
            rule,
            columnId: col.id,
            columnLabel: col.displayName,
            columnKeyForPassRate: col.id,
            regex: compiled.regex,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'allowed-values': {
          const col = requireColumnOnDataset(ds, rule.columnId, `Rule "${rule.name}"`);
          const set = new Set<string>();
          for (const v of rule.values) {
            const s = rule.trimFirst ? v.trim() : v;
            set.add(rule.caseInsensitive ? s.toLowerCase() : s);
          }
          prepared.push({
            rule,
            columnId: col.id,
            columnLabel: col.displayName,
            columnKeyForPassRate: col.id,
            allowedSet: set,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'date-range': {
          const col = requireColumnOnDataset(ds, rule.columnId, `Rule "${rule.name}"`);
          let minDateUtc: number | undefined;
          let maxDateUtc: number | undefined;
          if (rule.minDate && rule.minDate.trim().length > 0) {
            const parsed = parseDateComparableUtc(rule.minDate, 'auto-strict');
            if (!parsed.ok) {
              throw new PlatformError({
                code: 'INVALID_CONFIG',
                title: 'Invalid minimum date in rule',
                whatHappened: `Rule "${rule.name}" minDate "${rule.minDate}" is invalid: ${parsed.detail}`,
                whatIsUntouched: 'Validation did not run.',
                nextStep: 'Enter a valid ISO date such as 2026-01-01.',
              });
            }
            minDateUtc = parsed.utcMs;
          }
          if (rule.maxDate && rule.maxDate.trim().length > 0) {
            const parsed = parseDateComparableUtc(rule.maxDate, 'auto-strict');
            if (!parsed.ok) {
              throw new PlatformError({
                code: 'INVALID_CONFIG',
                title: 'Invalid maximum date in rule',
                whatHappened: `Rule "${rule.name}" maxDate "${rule.maxDate}" is invalid: ${parsed.detail}`,
                whatIsUntouched: 'Validation did not run.',
                nextStep: 'Enter a valid ISO date such as 2026-12-31.',
              });
            }
            maxDateUtc = parsed.utcMs;
          }
          prepared.push({
            rule,
            columnId: col.id,
            columnLabel: col.displayName,
            columnKeyForPassRate: col.id,
            minDateUtc,
            maxDateUtc,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'unique': {
          const cols = rule.columnIds.map((cid) =>
            requireColumnOnDataset(ds, cid, `Rule "${rule.name}"`),
          );
          prepared.push({
            rule,
            columnId: cols[0]!.id,
            columnLabel: cols.map((c) => c.displayName).join(' + '),
            columnKeyForPassRate: cols[0]!.id,
            colIds: cols.map((c) => c.id),
            uniqueSeen: new Map(),
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'cross-field': {
          const left = requireColumnOnDataset(ds, rule.leftColumnId, `Rule "${rule.name}"`);
          const right = requireColumnOnDataset(ds, rule.rightColumnId, `Rule "${rule.name}"`);
          prepared.push({
            rule,
            columnId: left.id,
            columnLabel: `${left.displayName} vs ${right.displayName}`,
            columnKeyForPassRate: left.id,
            rightColumnId: right.id,
            rightColumnLabel: right.displayName,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'referential': {
          const col = requireColumnOnDataset(ds, rule.columnId, `Rule "${rule.name}"`);
          const refVer = inputs[rule.referenceSlot] ?? inputs['reference'];
          if (!refVer) {
            throw new PlatformError({
              code: 'MISSING_INPUT_VERSION',
              title: 'Reference dataset missing',
              whatHappened: `Referential rule "${rule.name}" requires a reference dataset in slot "${rule.referenceSlot}".`,
              whatIsUntouched: 'No validation run was committed.',
              nextStep: 'Select the reference lookup table before running Check.',
            });
          }
          const refCol = requireColumnOnDataset(
            refVer,
            rule.referenceColumnId,
            `Rule "${rule.name}" (reference table)`,
          );
          const refSet = new Set<string>();
          for (let r = 0; r < refVer.rowCount; r += 1) {
            if ((r & 4095) === 0) ctx.assertNotAborted();
            const v = refVer.getCell(refCol.id, r);
            if (isCellBlank(v)) continue;
            let s = cellToDisplay(v);
            if (rule.trimFirst) s = s.trim();
            if (rule.caseInsensitive) s = s.toLowerCase();
            refSet.add(s);
          }
          prepared.push({
            rule,
            columnId: col.id,
            columnLabel: col.displayName,
            columnKeyForPassRate: col.id,
            refSet,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
        case 'expression': {
          const colNameMapLower = new Map<string, string>();
          for (const c of ds.schema) {
            colNameMapLower.set(c.displayName.toLowerCase(), c.id);
            colNameMapLower.set(c.id.toLowerCase(), c.id);
          }
          let ast: ExprNode;
          try {
            ast = parseFormulaExpression(rule.expression, {
              knownColumnsLower: new Set(colNameMapLower.keys()),
            });
          } catch (err) {
            throw new PlatformError({
              code: 'INVALID_EXPRESSION',
              title: 'Invalid validation formula',
              whatHappened: `Rule "${rule.name}" formula failed to parse: ${err instanceof Error ? err.message : String(err)}`,
              whatIsUntouched: 'Validation did not run.',
              nextStep: 'Check column brackets [Column Name] and function names in the expression.',
            });
          }
          const refs = Array.from(collectReferencedColumns(ast));
          const resolvedPrimary =
            (rule.columnId ? resolveColumnOptional(ds, rule.columnId) : null) ??
            (refs[0] ? resolveColumnOptional(ds, refs[0]) : null) ??
            ds.schema[0]!;
          prepared.push({
            rule,
            columnId: resolvedPrimary.id,
            columnLabel: rule.columnId
              ? resolvedPrimary.displayName
              : refs.length > 0
                ? refs.join(', ')
                : resolvedPrimary.displayName,
            columnKeyForPassRate: resolvedPrimary.id,
            exprAst: ast,
            colNameMapLower,
            evaluatedCount: 0,
            failedRows: new Set(),
          });
          break;
        }
      }
    }

    const issues: ValidationIssueRecord[] = [];
    const rowHasError = new Uint8Array(rowCount);
    const rowHasAnyIssue = new Uint8Array(rowCount);
    let errorCount = 0;
    let warningCount = 0;
    let infoCount = 0;
    let totalIssueCount = 0;

    const recordIssue = (
      p: PreparedRule,
      rowIndex: number,
      originalValue: string,
      reason: string,
      suggestedAction: string,
      fixHint?: ValidationFixHint,
    ): void => {
      totalIssueCount += 1;
      p.failedRows.add(rowIndex);
      rowHasAnyIssue[rowIndex] = 1;
      if (p.rule.severity === 'error') {
        rowHasError[rowIndex] = 1;
        errorCount += 1;
      } else if (p.rule.severity === 'warning') {
        warningCount += 1;
      } else {
        infoCount += 1;
      }
      if (issues.length < cfg.maxRecordedIssues) {
        issues.push({
          issueId: `val_${p.rule.id}_${rowIndex}`,
          ruleId: p.rule.id,
          ruleName: p.rule.name,
          ruleType: p.rule.type,
          severity: p.rule.severity,
          columnId: p.columnId,
          columnName: p.columnLabel,
          rowIndex,
          sourceRowNumber: headerOffset + rowIndex + 1,
          originalValue,
          reason,
          suggestedAction,
          formatPackId: p.rule.type === 'format-pack' ? p.rule.packId : undefined,
          fixHint,
        });
      }
    };

    // Row scan
    const progressStep = Math.max(1000, Math.floor(rowCount / 20));
    for (let r = 0; r < rowCount; r += 1) {
      if ((r & 2047) === 0) {
        ctx.assertNotAborted();
      }
      if (r > 0 && r % progressStep === 0) {
        ctx.emitProgress({
          stage: 'validating',
          processed: r,
          total: rowCount,
          percent: Math.min(90, Math.round((r / Math.max(1, rowCount)) * 90)),
          detail: `Checking row ${r.toLocaleString()} of ${rowCount.toLocaleString()}`,
        });
      }

      for (let pi = 0; pi < prepared.length; pi += 1) {
        const p = prepared[pi]!;
        const rule = p.rule;

        switch (rule.type) {
          case 'required': {
            p.evaluatedCount += 1;
            const val = ds.getCell(p.columnId, r);
            const missing =
              val === null ||
              val === undefined ||
              (typeof val === 'string' &&
                (rule.treatWhitespaceAsEmpty ? val.trim().length === 0 : val.length === 0));
            if (missing) {
              const rawStr = cellToDisplay(val);
              const fixHint =
                typeof val === 'string' && val.length > 0 && val.trim().length === 0
                  ? {
                      operationId: 'prepare.trim',
                      targetColumnIds: [p.columnId],
                      config: { mode: 'both' },
                      label: 'Trim blank-only whitespace',
                    }
                  : undefined;
              recordIssue(
                p,
                r,
                rawStr,
                `Required value in "${p.columnLabel}" is blank.`,
                'Provide a non-empty value in the source file or fill missing values.',
                fixHint,
              );
            }
            break;
          }

          case 'unique': {
            const cols = p.colIds!;
            const parts: string[] = [];
            let allBlank = true;
            for (const cid of cols) {
              const cell = ds.getCell(cid, r);
              if (!isCellBlank(cell)) allBlank = false;
              let str = cellToDisplay(cell);
              if (rule.caseInsensitive) str = str.toLowerCase();
              parts.push(str);
            }
            if (rule.ignoreBlanks && allBlank) {
              break;
            }
            p.evaluatedCount += 1;
            const key =
              parts.length === 1
                ? parts[0]!
                : parts.map((pt) => `${pt.length}:${pt}`).join('|');
            const seen = p.uniqueSeen!;
            const arr = seen.get(key);
            if (arr) {
              arr.push(r);
            } else {
              seen.set(key, [r]);
            }
            break;
          }

          case 'regex': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const str = cellToDisplay(val);
            if (!p.regex!.test(str)) {
              recordIssue(
                p,
                r,
                str,
                `Value "${str}" does not match pattern /${rule.pattern}/${rule.flags}.`,
                'Correct the format or trim extra spaces before re-running Check.',
                buildWhitespaceFixHint(p.columnId, str),
              );
            }
            break;
          }

          case 'numeric-range': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            const parsed =
              typeof val === 'number' && Number.isFinite(val)
                ? { ok: true as const, num: val }
                : (() => {
                    const dec = parseExactDecimal(rawStr, { allowCurrency: rule.allowCurrency });
                    return dec.ok
                      ? { ok: true as const, num: dec.value.toNumber() }
                      : { ok: false as const };
                  })();
            if (!parsed.ok) {
              recordIssue(
                p,
                r,
                rawStr,
                `"${rawStr}" is not a valid number.`,
                'Standardize numeric formatting or fix invalid characters.',
                {
                  operationId: 'prepare.standardize-number',
                  targetColumnIds: [p.columnId],
                  config: { thousandsSeparator: ',', decimalSeparator: '.', stripCurrency: true },
                  label: 'Standardize numbers',
                },
              );
              break;
            }
            const n = parsed.num;
            const minFail =
              rule.min !== undefined &&
              (rule.inclusiveMin ? n < rule.min : n <= rule.min);
            const maxFail =
              rule.max !== undefined &&
              (rule.inclusiveMax ? n > rule.max : n >= rule.max);
            if (minFail || maxFail) {
              const bounds = [
                rule.min !== undefined ? `${rule.inclusiveMin ? '>=' : '>'} ${rule.min}` : '',
                rule.max !== undefined ? `${rule.inclusiveMax ? '<=' : '<'} ${rule.max}` : '',
              ]
                .filter(Boolean)
                .join(' and ');
              recordIssue(
                p,
                r,
                rawStr,
                `Value ${n} is outside expected range (${bounds}).`,
                'Verify whether the amount or quantity is a data-entry outlier.',
              );
            }
            break;
          }

          case 'text-length': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            const target = rule.trimFirst ? rawStr.trim() : rawStr;
            const len = target.length;
            if (
              (rule.minLength !== undefined && len < rule.minLength) ||
              (rule.maxLength !== undefined && len > rule.maxLength)
            ) {
              const bounds = [
                rule.minLength !== undefined ? `min ${rule.minLength}` : '',
                rule.maxLength !== undefined ? `max ${rule.maxLength}` : '',
              ]
                .filter(Boolean)
                .join(', ');
              recordIssue(
                p,
                r,
                rawStr,
                `Text length ${len} violates bounds (${bounds}).`,
                'Check for truncated identifiers or trailing padding.',
                buildWhitespaceFixHint(p.columnId, rawStr),
              );
            }
            break;
          }

          case 'allowed-values': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            let test = rule.trimFirst ? rawStr.trim() : rawStr;
            if (rule.caseInsensitive) test = test.toLowerCase();
            if (!p.allowedSet!.has(test)) {
              recordIssue(
                p,
                r,
                rawStr,
                `"${rawStr}" is not in the allowed list (${rule.values.slice(0, 6).join(', ')}${rule.values.length > 6 ? ', ...' : ''}).`,
                'Map the value to an allowed category or add it to the profile.',
                buildWhitespaceFixHint(p.columnId, rawStr),
              );
            }
            break;
          }

          case 'date-range': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            const parsed = parseDateComparableUtc(val, rule.sourceFormat);
            if (!parsed.ok) {
              recordIssue(
                p,
                r,
                rawStr,
                `Invalid date "${rawStr}": ${parsed.detail}`,
                'Standardize dates to YYYY-MM-DD.',
                {
                  operationId: 'prepare.standardize-date',
                  targetColumnIds: [p.columnId],
                  config: { sourceFormat: rule.sourceFormat, targetFormat: 'YYYY-MM-DD' },
                  label: 'Standardize dates to YYYY-MM-DD',
                },
              );
              break;
            }
            if (
              (p.minDateUtc !== undefined && parsed.utcMs < p.minDateUtc) ||
              (p.maxDateUtc !== undefined && parsed.utcMs > p.maxDateUtc)
            ) {
              recordIssue(
                p,
                r,
                rawStr,
                `Date ${parsed.iso} falls outside allowed period (${rule.minDate ?? 'any'} to ${rule.maxDate ?? 'any'}).`,
                'Confirm the transaction date belongs to this reporting period.',
              );
            }
            break;
          }

          case 'cross-field': {
            const leftVal = ds.getCell(p.columnId, r);
            const rightVal = ds.getCell(p.rightColumnId!, r);
            if (rule.ignoreIfEitherBlank && (isCellBlank(leftVal) || isCellBlank(rightVal))) {
              break;
            }
            p.evaluatedCount += 1;
            const op = rule.operator;
            const isDateOp = op.endsWith('-date');
            let ok = false;
            let detailReason = '';
            if (isDateOp) {
              const dl = parseDateComparableUtc(leftVal, 'auto-strict');
              const dr = parseDateComparableUtc(rightVal, 'auto-strict');
              if (!dl.ok || !dr.ok) {
                detailReason = `Cannot compare dates "${cellToDisplay(leftVal)}" and "${cellToDisplay(rightVal)}".`;
              } else {
                if (op === 'after-date') ok = dl.utcMs > dr.utcMs;
                else if (op === 'after-or-equal-date') ok = dl.utcMs >= dr.utcMs;
                else if (op === 'before-date') ok = dl.utcMs < dr.utcMs;
                else if (op === 'before-or-equal-date') ok = dl.utcMs <= dr.utcMs;
                else ok = dl.utcMs === dr.utcMs;
                if (!ok) {
                  detailReason = `Expected "${p.columnLabel}" (${dl.iso} ${op} ${dr.iso}) to hold.`;
                }
              }
            } else {
              const nl = parseExactDecimal(
                typeof leftVal === 'number' ? leftVal : cellToDisplay(leftVal),
                { allowCurrency: true },
              );
              const nr = parseExactDecimal(
                typeof rightVal === 'number' ? rightVal : cellToDisplay(rightVal),
                { allowCurrency: true },
              );
              if (nl.ok && nr.ok) {
                const cmp = nl.value.cmp(nr.value);
                if (op === '=') ok = cmp === 0;
                else if (op === '!=') ok = cmp !== 0;
                else if (op === '<') ok = cmp < 0;
                else if (op === '<=') ok = cmp <= 0;
                else if (op === '>') ok = cmp > 0;
                else ok = cmp >= 0;
              } else {
                const sl = cellToDisplay(leftVal);
                const sr = cellToDisplay(rightVal);
                if (op === '=') ok = sl === sr;
                else if (op === '!=') ok = sl !== sr;
                else {
                  const cmp = sl.localeCompare(sr);
                  if (op === '<') ok = cmp < 0;
                  else if (op === '<=') ok = cmp <= 0;
                  else if (op === '>') ok = cmp > 0;
                  else ok = cmp >= 0;
                }
              }
              if (!ok) {
                detailReason = `Cross-field check failed: ${cellToDisplay(leftVal)} ${op} ${cellToDisplay(rightVal)} is false.`;
              }
            }
            if (!ok) {
              recordIssue(
                p,
                r,
                `${cellToDisplay(leftVal)} | ${cellToDisplay(rightVal)}`,
                detailReason,
                `Review both "${p.columnLabel}" columns on this row.`,
              );
            }
            break;
          }

          case 'referential': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            let test = rule.trimFirst ? rawStr.trim() : rawStr;
            if (rule.caseInsensitive) test = test.toLowerCase();
            if (!p.refSet!.has(test)) {
              recordIssue(
                p,
                r,
                rawStr,
                `"${rawStr}" was not found in reference column "${rule.referenceColumnId}".`,
                'Add the missing master record or correct the foreign key value.',
                buildWhitespaceFixHint(p.columnId, rawStr),
              );
            }
            break;
          }

          case 'expression': {
            p.evaluatedCount += 1;
            try {
              const res = evaluateFormulaAst(p.exprAst!, (colName) => {
                const cid = p.colNameMapLower!.get(colName.trim().toLowerCase());
                return cid ? ds.getCell(cid, r) : null;
              });
              const pass =
                res === true ||
                (typeof res === 'number' && res !== 0 && !Number.isNaN(res)) ||
                (typeof res === 'string' &&
                  res.trim().length > 0 &&
                  res.trim().toLowerCase() !== 'false' &&
                  res.trim() !== '0');
              if (!pass) {
                recordIssue(
                  p,
                  r,
                  cellToDisplay(ds.getCell(p.columnId, r)),
                  `Expression "${rule.expression}" evaluated to false.`,
                  'Inspect the columns referenced by this expression.',
                );
              }
            } catch (err) {
              recordIssue(
                p,
                r,
                cellToDisplay(ds.getCell(p.columnId, r)),
                `Expression evaluation error: ${err instanceof Error ? err.message : String(err)}`,
                'Check for blank denominators or invalid values on this row.',
              );
            }
            break;
          }

          case 'format-pack': {
            const val = ds.getCell(p.columnId, r);
            if (rule.ignoreBlanks && isCellBlank(val)) break;
            p.evaluatedCount += 1;
            const rawStr = cellToDisplay(val);
            const pack = getFormatPack(rule.packId);
            const check = pack.validate(rawStr, rule.params);
            if (!check.valid) {
              recordIssue(
                p,
                r,
                rawStr,
                `${check.reason ?? `${pack.label} format check failed.`} (${FORMAT_CHECK_DISCLAIMER})`,
                `Verify the ${pack.label} syntax on this row.`,
                buildWhitespaceFixHint(p.columnId, rawStr),
              );
            }
            break;
          }
        }
      }
    }

    // Finalize unique checks after row scan
    for (const p of prepared) {
      if (p.rule.type !== 'unique' || !p.uniqueSeen) continue;
      for (const [key, rowIndices] of p.uniqueSeen.entries()) {
        if (rowIndices.length > 1) {
          for (const rIdx of rowIndices) {
            recordIssue(
              p,
              rIdx,
              key,
              `Duplicate value "${key}" appears ${rowIndices.length} times in ${p.columnLabel} (rows ${rowIndices.slice(0, 5).map((x) => headerOffset + x + 1).join(', ')}${rowIndices.length > 5 ? ', ...' : ''}).`,
              'Remove duplicate rows or confirm intentional repeats.',
              p.colIds!.length === 1
                ? {
                    operationId: 'prepare.deduplicate',
                    targetColumnIds: p.colIds!,
                    config: { keep: 'first' },
                    label: 'Keep first unique row and remove duplicates',
                  }
                : undefined,
            );
          }
        }
      }
    }

    // Partition passed vs failed rows
    const passedIndices: number[] = [];
    const failedIndices: number[] = [];
    for (let r = 0; r < rowCount; r += 1) {
      const failed =
        cfg.passMode === 'no-errors' ? rowHasError[r] === 1 : rowHasAnyIssue[r] === 1;
      if (failed) {
        failedIndices.push(r);
      } else {
        passedIndices.push(r);
      }
    }

    // Sort issues deterministically by rowIndex then ruleId
    issues.sort((a, b) => a.rowIndex - b.rowIndex || a.ruleId.localeCompare(b.ruleId));

    const ruleSummaries: ValidationRuleSummary[] = prepared.map((p) => {
      const failedCount = p.failedRows.size;
      const evalDenom = Math.max(1, p.evaluatedCount);
      const passRatePct =
        p.evaluatedCount === 0
          ? 100
          : Math.round(((p.evaluatedCount - failedCount) / evalDenom) * 1000) / 10;
      return {
        ruleId: p.rule.id,
        ruleName: p.rule.name,
        ruleType: p.rule.type,
        severity: p.rule.severity,
        columnLabel: p.columnLabel,
        evaluatedCount: p.evaluatedCount,
        failedCount,
        passRatePct: Math.max(0, Math.min(100, passRatePct)),
      };
    });

    // Per-column pass rates (100% if no rules targeted that column)
    const columnFailedRows: Record<string, Set<number>> = {};
    const columnEvalMax: Record<string, number> = {};
    for (const p of prepared) {
      const cid = p.columnKeyForPassRate;
      columnFailedRows[cid] ??= new Set();
      for (const fr of p.failedRows) {
        columnFailedRows[cid]!.add(fr);
      }
      columnEvalMax[cid] = Math.max(columnEvalMax[cid] ?? 0, p.evaluatedCount);
    }
    const columnPassRates: Record<string, number> = {};
    for (const col of ds.schema) {
      const failed = columnFailedRows[col.id]?.size ?? 0;
      const denom = columnEvalMax[col.id] ?? 0;
      columnPassRates[col.id] =
        denom === 0 ? 100 : Math.max(0, Math.round(((denom - failed) / denom) * 1000) / 10);
    }

    const now = ctx.idGen.now();
    const reportDataset = buildRuleReportDataset({
      id: ctx.idGen.next('ver'),
      parentVersionId: ds.id,
      rootVersionId: ds.rootVersionId,
      runId: ctx.runId,
      label: `${ds.label} · Validation Report`,
      origin: ds.origin,
      createdAt: now,
      issues,
    });

    const passedDataset = subsetDatasetByIndices({
      source: ds,
      indices: passedIndices,
      id: ctx.idGen.next('ver'),
      runId: ctx.runId,
      label: `${ds.label} · Passed`,
      createdAt: now,
    });

    const failedDataset = subsetDatasetByIndices({
      source: ds,
      indices: failedIndices,
      id: ctx.idGen.next('ver'),
      runId: ctx.runId,
      label: `${ds.label} · Failed`,
      createdAt: now,
    });

    const durationMs = Math.max(1, Date.now() - t0);
    const report: ValidationReport = {
      runId: ctx.runId,
      datasetVersionId: ds.id,
      datasetLabel: ds.label,
      profileId: cfg.profileId,
      profileName: cfg.profileName,
      executedAt: now,
      durationMs,
      totalRows: rowCount,
      passedRowCount: passedIndices.length,
      failedRowCount: failedIndices.length,
      errorCount,
      warningCount,
      infoCount,
      totalIssueCount,
      passMode: cfg.passMode,
      ruleSummaries,
      issues,
      columnPassRates,
    };

    ctx.emitProgress({
      stage: 'complete',
      processed: rowCount,
      total: rowCount,
      percent: 100,
      detail: `Checked ${rowCount.toLocaleString()} rows across ${activeRules.length} rules`,
    });

    return {
      versions: {
        report: reportDataset,
        passed: passedDataset,
        failed: failedDataset,
      },
      report,
      stats: {
        totalRows: rowCount,
        passedRowCount: passedIndices.length,
        failedRowCount: failedIndices.length,
        totalIssueCount,
        errorCount,
        warningCount,
        infoCount,
      },
      summary: `Validated ${rowCount.toLocaleString()} rows (${passedIndices.length.toLocaleString()} passed, ${failedIndices.length.toLocaleString()} failed, ${totalIssueCount.toLocaleString()} issues)`,
    };
  },
};
