import { z } from 'zod';
import { PlatformError } from '../model/types';
import type { FormatPackId } from './formatPacks';

export const VALIDATION_PROFILE_SCHEMA_VERSION = 1 as const;

export const ValidationSeveritySchema = z.enum(['error', 'warning', 'info']);
export type ValidationSeverity = z.infer<typeof ValidationSeveritySchema>;

export const FormatPackIdSchema = z.enum([
  'email',
  'url',
  'iso-date',
  'phone',
  'iban',
  'gstin',
  'pan',
  'eu-vat',
]);

const BaseRuleFields = {
  id: z.string().min(1),
  name: z.string().min(1),
  enabled: z.boolean().default(true),
  severity: ValidationSeveritySchema.default('error'),
  description: z.string().optional(),
};

export const RequiredRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('required'),
  columnId: z.string().min(1),
  treatWhitespaceAsEmpty: z.boolean().default(true),
});

export const UniqueRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('unique'),
  columnIds: z.array(z.string().min(1)).min(1),
  ignoreBlanks: z.boolean().default(true),
  caseInsensitive: z.boolean().default(false),
});

export const RegexRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('regex'),
  columnId: z.string().min(1),
  pattern: z.string().min(1).max(512),
  flags: z.string().max(8).default(''),
  ignoreBlanks: z.boolean().default(true),
});

export const NumericRangeRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('numeric-range'),
  columnId: z.string().min(1),
  min: z.number().finite().optional(),
  max: z.number().finite().optional(),
  inclusiveMin: z.boolean().default(true),
  inclusiveMax: z.boolean().default(true),
  allowCurrency: z.boolean().default(true),
  ignoreBlanks: z.boolean().default(true),
});

export const TextLengthRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('text-length'),
  columnId: z.string().min(1),
  minLength: z.number().int().min(0).optional(),
  maxLength: z.number().int().min(0).optional(),
  trimFirst: z.boolean().default(false),
  ignoreBlanks: z.boolean().default(true),
});

export const AllowedValuesRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('allowed-values'),
  columnId: z.string().min(1),
  values: z.array(z.string()).min(1),
  caseInsensitive: z.boolean().default(false),
  trimFirst: z.boolean().default(true),
  ignoreBlanks: z.boolean().default(true),
});

export const DateRangeRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('date-range'),
  columnId: z.string().min(1),
  minDate: z.string().optional(),
  maxDate: z.string().optional(),
  sourceFormat: z
    .enum([
      'auto-strict',
      'YYYY-MM-DD',
      'MM/DD/YYYY',
      'DD/MM/YYYY',
      'DD-MM-YYYY',
      'MM-DD-YYYY',
      'MMM DD, YYYY',
      'EXCEL_SERIAL',
    ])
    .default('auto-strict'),
  ignoreBlanks: z.boolean().default(true),
});

export const CrossFieldOperatorSchema = z.enum([
  '=',
  '!=',
  '<',
  '<=',
  '>',
  '>=',
  'after-date',
  'after-or-equal-date',
  'before-date',
  'before-or-equal-date',
  'equals-date',
]);
export type CrossFieldOperator = z.infer<typeof CrossFieldOperatorSchema>;

export const CrossFieldRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('cross-field'),
  leftColumnId: z.string().min(1),
  operator: CrossFieldOperatorSchema,
  rightColumnId: z.string().min(1),
  ignoreIfEitherBlank: z.boolean().default(true),
});

export const ReferentialRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('referential'),
  columnId: z.string().min(1),
  referenceSlot: z.string().min(1).default('reference'),
  referenceColumnId: z.string().min(1),
  caseInsensitive: z.boolean().default(false),
  trimFirst: z.boolean().default(true),
  ignoreBlanks: z.boolean().default(true),
});

export const ExpressionRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('expression'),
  columnId: z.string().optional(),
  expression: z.string().min(1).max(1024),
});

export const FormatPackRuleSchema = z.object({
  ...BaseRuleFields,
  type: z.literal('format-pack'),
  columnId: z.string().min(1),
  packId: FormatPackIdSchema,
  params: z.record(z.string(), z.unknown()).default({}),
  ignoreBlanks: z.boolean().default(true),
});

export const ValidationRuleSchema = z.discriminatedUnion('type', [
  RequiredRuleSchema,
  UniqueRuleSchema,
  RegexRuleSchema,
  NumericRangeRuleSchema,
  TextLengthRuleSchema,
  AllowedValuesRuleSchema,
  DateRangeRuleSchema,
  CrossFieldRuleSchema,
  ReferentialRuleSchema,
  ExpressionRuleSchema,
  FormatPackRuleSchema,
]);

export type ValidationRule = z.infer<typeof ValidationRuleSchema>;
export type ValidationRuleType = ValidationRule['type'];

export const ValidationProfileSchema = z.object({
  schemaVersion: z.literal(VALIDATION_PROFILE_SCHEMA_VERSION),
  id: z.string().min(1),
  name: z.string().trim().min(1),
  description: z.string().default(''),
  createdAt: z.number(),
  updatedAt: z.number(),
  rules: z.array(ValidationRuleSchema),
});

export type ValidationProfile = z.infer<typeof ValidationProfileSchema>;

export interface ValidationFixHint {
  readonly operationId: string;
  readonly targetColumnIds: readonly string[];
  readonly config: Readonly<Record<string, unknown>>;
  readonly label: string;
}

export interface ValidationIssueRecord {
  readonly issueId: string;
  readonly ruleId: string;
  readonly ruleName: string;
  readonly ruleType: ValidationRuleType;
  readonly severity: ValidationSeverity;
  readonly columnId: string;
  readonly columnName: string;
  readonly rowIndex: number;
  readonly sourceRowNumber: number;
  readonly originalValue: string;
  readonly reason: string;
  readonly suggestedAction: string;
  readonly formatPackId?: FormatPackId;
  readonly fixHint?: ValidationFixHint;
}

export interface ValidationRuleSummary {
  readonly ruleId: string;
  readonly ruleName: string;
  readonly ruleType: ValidationRuleType;
  readonly severity: ValidationSeverity;
  readonly columnLabel: string;
  readonly evaluatedCount: number;
  readonly failedCount: number;
  readonly passRatePct: number;
}

export interface ValidationReport {
  readonly runId: string;
  readonly datasetVersionId: string;
  readonly datasetLabel: string;
  readonly profileId?: string;
  readonly profileName?: string;
  readonly executedAt: number;
  readonly durationMs: number;
  readonly totalRows: number;
  readonly passedRowCount: number;
  readonly failedRowCount: number;
  readonly errorCount: number;
  readonly warningCount: number;
  readonly infoCount: number;
  readonly totalIssueCount: number;
  readonly passMode: 'no-errors' | 'no-issues';
  readonly ruleSummaries: readonly ValidationRuleSummary[];
  readonly issues: readonly ValidationIssueRecord[];
  readonly columnPassRates: Readonly<Record<string, number>>;
}

export function serializeValidationProfileJson(profile: ValidationProfile): string {
  return JSON.stringify(profile, null, 2);
}

export function parseValidationProfileJson(raw: unknown): ValidationProfile {
  if (!raw || typeof raw !== 'object') {
    throw new PlatformError({
      code: 'INVALID_VALIDATION_PROFILE',
      title: 'Invalid validation profile JSON',
      whatHappened: 'Expected a JSON object for the validation profile.',
      whatIsUntouched: 'Existing validation rules were not modified.',
      nextStep: 'Select a valid .json validation profile exported from ALVEIL.',
    });
  }
  const obj = raw as Record<string, unknown>;
  const version = typeof obj.schemaVersion === 'number' ? obj.schemaVersion : 1;
  if (version !== VALIDATION_PROFILE_SCHEMA_VERSION) {
    throw new PlatformError({
      code: 'UNSUPPORTED_VALIDATION_PROFILE_VERSION',
      title: 'Unsupported validation profile version',
      whatHappened: `Validation profile schemaVersion "${String(version)}" is not supported by this version of ALVEIL.`,
      whatIsUntouched: 'Existing validation rules remain unchanged.',
      nextStep: 'Export a schemaVersion 1 validation profile JSON file.',
    });
  }
  const parsed = ValidationProfileSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new PlatformError({
      code: 'INVALID_VALIDATION_PROFILE',
      title: 'Validation profile schema error',
      whatHappened: issue
        ? `${issue.path.join('.') || 'profile'}: ${issue.message}`
        : 'Validation profile contains malformed rules.',
      whatIsUntouched: 'Existing validation rules remain unchanged.',
      nextStep: 'Verify all rule fields and types inside the JSON file.',
    });
  }
  return parsed.data;
}
