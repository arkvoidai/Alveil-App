import { z } from 'zod';
import type { ColumnProfile, ColumnStorage } from '../../engine/import/types';
import { profileColumnStorage } from '../../engine/profile/profiler';
import type { ColumnId } from '../../engine/types';
import { materializeColumnRaw, materializeSparseSidecar } from '../model/ColumnStore';
import type { OperationDefinition } from '../engine/Operation';
import { PlatformError } from '../model/types';

export const ProfileDatasetConfigSchema = z.object({
  columnIds: z.array(z.string()).optional(),
});

export type ProfileDatasetConfig = z.infer<typeof ProfileDatasetConfigSchema>;

export interface DatasetProfileReport {
  readonly versionId: string;
  readonly profilesByColumnId: Readonly<Record<string, ColumnProfile>>;
}

export const profileDatasetOperation: OperationDefinition<ProfileDatasetConfig> = {
  id: 'profile.dataset',
  version: '1.0.0',
  category: 'profile',
  title: 'Profile dataset columns',
  description:
    'Computes null counts, distinct counts, mixed-type heuristics, and sample metrics per column.',
  configSchema: ProfileDatasetConfigSchema,
  execute(inputs, config, ctx) {
    const version = inputs['dataset'];
    if (!version) {
      throw new PlatformError({
        code: 'MISSING_INPUT_VERSION',
        title: 'No dataset provided for profiling',
        whatHappened: 'Operation "profile.dataset" requires a "dataset" input version.',
        whatIsUntouched: 'No state or ledger entries changed.',
        nextStep: 'Select or import a dataset before profiling columns.',
      });
    }

    const targetCols =
      config.columnIds && config.columnIds.length > 0
        ? version.schema.filter((c) => config.columnIds!.includes(c.id))
        : version.schema;

    const profilesByColumnId: Record<string, ColumnProfile> = {};
    let totalNulls = 0;

    targetCols.forEach((col, idx) => {
      ctx.assertNotAborted();
      const chunkSet = version.store.columns[col.id];
      const storage: ColumnStorage = {
        columnId: col.id as ColumnId,
        raw: materializeColumnRaw(version.store, col.id),
        displayText: materializeSparseSidecar(
          chunkSet?.displayTextChunks,
          version.rowCount,
          version.store.chunkSize,
        ),
        formula: materializeSparseSidecar(
          chunkSet?.formulaChunks,
          version.rowCount,
          version.store.chunkSize,
        ),
      };
      const profile = profileColumnStorage(version.id, col.id as ColumnId, storage);
      profilesByColumnId[col.id] = profile;
      totalNulls += profile.nullCount;
      ctx.emitProgress({
        stage: 'profiling',
        processed: idx + 1,
        total: targetCols.length,
        percent: Math.round(((idx + 1) / Math.max(1, targetCols.length)) * 100),
        detail: col.displayName,
      });
    });

    const report: DatasetProfileReport = {
      versionId: version.id,
      profilesByColumnId,
    };

    return {
      report,
      summary: `Profiled ${targetCols.length} column(s) across ${version.rowCount.toLocaleString()} rows`,
      stats: {
        columnsProfiled: targetCols.length,
        totalNullCells: totalNulls,
        rows: version.rowCount,
      },
    };
  },
};
