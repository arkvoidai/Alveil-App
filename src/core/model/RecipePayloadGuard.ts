import { PlatformError } from './types';

export function assertRecipeConfigOnly(payload: unknown): void {
  if (!payload || typeof payload !== 'object') {
    throw new PlatformError({
      code: 'INVALID_RECIPE_PAYLOAD',
      title: 'Invalid Recipe Payload',
      whatHappened: 'Recipe payload must be a valid configuration object.',
      whatIsUntouched: 'Existing workbench workspace state and local tables are unchanged.',
      nextStep: 'Check recipe structure before publishing.',
    });
  }

  const str = JSON.stringify(payload).toLowerCase();
  const forbidden = [
    'rows',
    'cells',
    'records',
    'rowdata',
    'row_data',
    'cellvalues',
    'cell_values',
    'spreadsheetdata',
    'samplevalues',
    'displaytext',
    'raw',
  ];

  for (const key of forbidden) {
    if (str.includes(`"${key}"`) || str.includes(`'${key}'`)) {
      throw new PlatformError({
        code: 'ROW_DATA_DETECTED_IN_RECIPE',
        title: 'Row Data Prohibited',
        whatHappened: `Recipe or shared workflow payload contains prohibited key "${key}" suggesting row or cell data.`,
        whatIsUntouched: 'Existing workbench workspace state and local tables are unchanged.',
        nextStep: 'Remove all dataset rows and cell values from recipes before sharing.',
      });
    }
  }
}
