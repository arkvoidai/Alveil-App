import { z } from 'zod';
import {
  defaultFileSource,
  FileSourceConfigSchema,
  type FileSourceConfig,
} from '../connectors/FileSource';
import type { OperationDefinition } from '../engine/Operation';

export const ingestFileOperation: OperationDefinition<FileSourceConfig> = {
  id: 'ingest.file',
  version: '1.0.0',
  category: 'ingest',
  title: 'Import spreadsheet file',
  description:
    'Reads a CSV, TSV, or XLSX buffer into a validated immutable root DatasetVersion.',
  configSchema: FileSourceConfigSchema as z.ZodType<FileSourceConfig>,
  explain(cfg, summary) {
    if (summary) return summary;
    return `Load spreadsheet "${cfg.filename}".`;
  },
  async execute(_inputs, config, ctx) {
    const dataset = await defaultFileSource.read(config, ctx);
    return {
      versions: { dataset },
      summary: `Imported ${dataset.origin.filename} (${dataset.rowCount.toLocaleString()} rows, ${dataset.schema.length} columns)`,
      stats: {
        rows: dataset.rowCount,
        columns: dataset.schema.length,
        byteSize: dataset.origin.byteSize,
      },
    };
  },
};
