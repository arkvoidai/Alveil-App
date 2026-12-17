import type { ColumnId } from '../../../engine/types';
import type { ColumnarDataset } from '../../../engine/import/types';
import type {
  CleaningOperationGroup,
  CleaningOperationType,
} from '../../../engine/cleaning/types';

export interface OperationMeta {
  type: CleaningOperationType;
  group: CleaningOperationGroup;
  label: string;
  shortDesc: string;
  keywords: string;
  targetMode: 'multi-column' | 'single-column' | 'dataset' | 'optional-multi-column';
  expertOnly?: boolean;
}

export const OPERATION_GROUPS: CleaningOperationGroup[] = [
  'Text',
  'Empty values',
  'Duplicates',
  'Numbers',
  'Dates',
  'Columns',
];

export const OPERATION_CATALOG: OperationMeta[] = [
  // Text
  {
    type: 'trim',
    group: 'Text',
    label: 'Trim whitespace',
    shortDesc: 'Remove leading or trailing spaces and tabs.',
    keywords: 'spaces strip leading trailing',
    targetMode: 'multi-column',
  },
  {
    type: 'collapse-whitespace',
    group: 'Text',
    label: 'Collapse spaces',
    shortDesc: 'Turn repeated spaces into single spaces.',
    keywords: 'multiple spaces double tabs normalize',
    targetMode: 'multi-column',
  },
  {
    type: 'change-case',
    group: 'Text',
    label: 'Change case',
    shortDesc: 'Convert to lowercase, UPPERCASE, Title, or Sentence.',
    keywords: 'upper lower title sentence capital',
    targetMode: 'multi-column',
  },
  {
    type: 'unicode-normalize',
    group: 'Text',
    label: 'Unicode normalize',
    shortDesc: 'Standardize accented characters using NFC or NFKC.',
    keywords: 'nfc nfkc accents encoding compatibility',
    targetMode: 'multi-column',
    expertOnly: true,
  },
  {
    type: 'remove-characters',
    group: 'Text',
    label: 'Remove characters',
    shortDesc: 'Strip presets, specific characters, or safe regex matches.',
    keywords: 'punctuation digits symbols regex strip',
    targetMode: 'multi-column',
  },
  {
    type: 'find-replace',
    group: 'Text',
    label: 'Find & replace',
    shortDesc: 'Replace matching text or guarded regex patterns.',
    keywords: 'search substitute pattern replace',
    targetMode: 'multi-column',
  },

  // Empty values
  {
    type: 'normalize-placeholders',
    group: 'Empty values',
    label: 'Convert placeholders',
    shortDesc: 'Turn tokens like N/A, NULL, NONE, or "-" into empty cells.',
    keywords: 'null na none dash missing blank',
    targetMode: 'multi-column',
  },
  {
    type: 'remove-blank-rows',
    group: 'Empty values',
    label: 'Remove blank rows',
    shortDesc: 'Move rows where every cell is empty to the Removed tray.',
    keywords: 'empty rows delete clear',
    targetMode: 'dataset',
  },
  {
    type: 'remove-empty-columns',
    group: 'Empty values',
    label: 'Remove empty columns',
    shortDesc: 'Drop columns containing zero values after confirmation.',
    keywords: 'blank columns prune empty',
    targetMode: 'dataset',
  },

  // Duplicates
  {
    type: 'deduplicate',
    group: 'Duplicates',
    label: 'Resolve duplicates',
    shortDesc: 'Inspect duplicate groups and choose keep-first, keep-last, or manual.',
    keywords: 'dedup unique groups exact keys',
    targetMode: 'optional-multi-column',
  },

  // Numbers
  {
    type: 'standardize-number',
    group: 'Numbers',
    label: 'Standardize numbers',
    shortDesc: 'Parse currency and regional separators while keeping ambiguous values safe.',
    keywords: 'currency thousands decimal parse numeric eu us',
    targetMode: 'multi-column',
  },

  // Dates
  {
    type: 'standardize-date',
    group: 'Dates',
    label: 'Standardize dates',
    shortDesc: 'Inspect detected date formats and convert safely with ambiguity flags.',
    keywords: 'iso date format ambiguous month day year',
    targetMode: 'multi-column',
  },

  // Columns
  {
    type: 'rename-column',
    group: 'Columns',
    label: 'Rename column',
    shortDesc: 'Update a column header without touching underlying records.',
    keywords: 'header label title column',
    targetMode: 'single-column',
  },
  {
    type: 'reorder-columns',
    group: 'Columns',
    label: 'Reorder columns',
    shortDesc: 'Drag and drop or step columns into your preferred order.',
    keywords: 'move order arrange columns position',
    targetMode: 'dataset',
  },
  {
    type: 'remove-column',
    group: 'Columns',
    label: 'Remove columns',
    shortDesc: 'Exclude selected columns from the derived dataset.',
    keywords: 'drop delete column hide',
    targetMode: 'multi-column',
  },
  {
    type: 'derived-column',
    group: 'Columns',
    label: 'Create derived column',
    shortDesc: 'Build a new column from declarative rules (join, slice, split, coalesce).',
    keywords: 'concatenate split extract left right coalesce new column',
    targetMode: 'dataset',
  },
  {
    type: 'confirm-type',
    group: 'Columns',
    label: 'Confirm column type',
    shortDesc: 'Explicitly lock column type as text, number, date, or identifier.',
    keywords: 'type schema string number date identifier leading zeros',
    targetMode: 'single-column',
  },
];

export function getOperationMeta(type: CleaningOperationType): OperationMeta {
  return (
    OPERATION_CATALOG.find((op) => op.type === type) ?? OPERATION_CATALOG[0]!
  );
}

export function buildDefaultConfigForOperation(
  type: CleaningOperationType,
  dataset: ColumnarDataset,
  targetColumnIds: ColumnId[],
): Record<string, unknown> {
  const firstColId = targetColumnIds[0] ?? dataset.meta.columns[0]?.id;
  const firstCol = dataset.meta.columns.find((c) => c.id === firstColId);
  const secondColId = dataset.meta.columns[1]?.id ?? firstColId;

  switch (type) {
    case 'trim':
      return { mode: 'both' };
    case 'collapse-whitespace':
      return { collapseNewlines: true };
    case 'change-case':
      return { mode: 'title' };
    case 'unicode-normalize':
      return { form: 'NFC' };
    case 'remove-characters':
      return { mode: 'preset', preset: 'punctuation', customChars: '', regexPattern: '', regexFlags: 'g' };
    case 'find-replace':
      return { find: '', replace: '', useRegex: false, caseSensitive: false, replaceAll: true };
    case 'normalize-placeholders':
      return { tokens: ['NULL', 'N/A', 'NONE', '-'], caseSensitive: false, action: 'to-empty' };
    case 'remove-blank-rows':
    case 'remove-empty-columns':
    case 'remove-column':
      return {};
    case 'deduplicate':
      return {
        scope: targetColumnIds.length > 0 ? 'selected-columns' : 'all-columns',
        resolution: 'keep-first',
        manualKeepByGroup: {},
      };
    case 'standardize-number':
      return {
        thousandsSeparator: ',',
        decimalSeparator: '.',
        stripCurrency: true,
        outputMode: 'number',
      };
    case 'standardize-date':
      return {
        sourceFormat: 'auto-strict',
        targetFormat: 'YYYY-MM-DD',
      };
    case 'rename-column':
      return { newName: firstCol?.displayName ?? '' };
    case 'reorder-columns':
      return { orderedColumnIds: dataset.meta.columns.map((c) => c.id) };
    case 'derived-column':
      return {
        newColumnName: 'combined_field',
        rule: {
          kind: 'concatenate',
          sourceColumnIds: [firstColId, secondColId].filter(Boolean),
          separator: ' ',
        },
      };
    case 'confirm-type': {
      const current = firstCol?.confirmedType ?? firstCol?.inferredType ?? 'string';
      const mapped =
        current === 'number' || current === 'integer' || current === 'currency'
          ? 'number'
          : current === 'date'
            ? 'date'
            : current === 'identifier'
              ? 'identifier'
              : 'string';
      return { targetType: mapped };
    }
  }
}
