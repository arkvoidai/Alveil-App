import type { ColumnId } from '../engine/types';
import type {
  ColumnarDataset,
  ColumnProfile,
  ColumnStorage,
  CsvDelimiterOption,
  EncodingOption,
  ImportErrorPayload,
  ImportFinalizationSheetConfig,
  ParsedFileInspection,
} from '../engine/import/types';

export type ImportWorkerRequest =
  | {
      type: 'inspect-file';
      requestId: string;
      fileId: string;
      filename: string;
      buffer: ArrayBuffer;
      lastModifiedAt: number;
      delimiterOverride?: CsvDelimiterOption;
      encodingOverride?: EncodingOption;
    }
  | {
      type: 'reparse-csv';
      requestId: string;
      fileId: string;
      delimiterOverride: CsvDelimiterOption;
      encodingOverride: EncodingOption;
    }
  | {
      type: 'finalize-import';
      requestId: string;
      fileId: string;
      importedVia: 'file-picker' | 'dropzone';
      sheets: ImportFinalizationSheetConfig[];
    }
  | {
      type: 'release-file';
      requestId: string;
      fileId: string;
    };

export type ImportWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      stage: 'parsing' | 'inferring';
      percent: number;
      processedRows: number;
    }
  | {
      type: 'inspect-complete';
      requestId: string;
      inspection: ParsedFileInspection;
    }
  | {
      type: 'finalize-complete';
      requestId: string;
      datasets: ColumnarDataset[];
    }
  | {
      type: 'released';
      requestId: string;
      fileId: string;
    }
  | {
      type: 'error';
      requestId: string;
      error: ImportErrorPayload;
    };

export type ProfileWorkerRequest = {
  type: 'profile-column';
  requestId: string;
  datasetId: string;
  columnId: ColumnId;
  storage: ColumnStorage;
};

export type ProfileWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      percent: number;
      processedRows: number;
    }
  | {
      type: 'profile-complete';
      requestId: string;
      profile: ColumnProfile;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

export type CleaningWorkerRequest =
  | {
      type: 'preview-clean';
      requestId: string;
      dataset: ColumnarDataset;
      rowOriginIndices: number[];
      operationType: import('../engine/cleaning/types').CleaningOperationType;
      targetColumnIds: ColumnId[];
      config: Record<string, unknown>;
    }
  | {
      type: 'run-pipeline';
      requestId: string;
      originalDataset: ColumnarDataset;
      steps: import('../engine/cleaning/types').CleaningTransformation[];
      pointer: number;
    }
  | {
      type: 'suggest-fixes';
      requestId: string;
      dataset: ColumnarDataset;
    };

export type CleaningWorkerResponse =
  | {
      type: 'preview-complete';
      requestId: string;
      preview: import('../engine/cleaning/types').CleaningPreviewResult;
    }
  | {
      type: 'pipeline-complete';
      requestId: string;
      result: import('../engine/cleaning/types').DerivedDatasetResult;
    }
  | {
      type: 'suggestions-complete';
      requestId: string;
      suggestions: import('../engine/cleaning/types').SuggestedFix[];
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };

export type ReconcileWorkerRequest =
  | {
      type: 'run-reconcile';
      requestId: string;
      runId: string;
      leftDataset: ColumnarDataset;
      rightDataset: ColumnarDataset;
      leftRowOriginIndices?: number[];
      rightRowOriginIndices?: number[];
      config: import('../engine/reconciliation/types').ReconciliationConfig;
    }
  | {
      type: 'export-xlsx-report';
      requestId: string;
      run: import('../engine/reconciliation/types').ReconciliationRun;
      annotations: Record<string, import('../engine/reconciliation/types').ReviewAnnotation>;
      options: import('../engine/reconciliation/types').ReconciliationReportOptions;
    };

export type ReconcileWorkerResponse =
  | {
      type: 'progress';
      requestId: string;
      stage: string;
      percent: number;
      detail: string;
    }
  | {
      type: 'reconcile-complete';
      requestId: string;
      run: import('../engine/reconciliation/types').ReconciliationRun;
    }
  | {
      type: 'export-complete';
      requestId: string;
      filename: string;
      blob: Blob;
    }
  | {
      type: 'error';
      requestId: string;
      message: string;
    };
