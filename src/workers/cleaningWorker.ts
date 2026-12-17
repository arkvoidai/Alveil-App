/// <reference lib="webworker" />

import {
  previewCleaningOperation,
  runCleaningPipeline,
  suggestCleaningFixes,
} from '../engine/cleaning/pipeline';
import type { CleaningWorkerRequest, CleaningWorkerResponse } from './messages';

function post(msg: CleaningWorkerResponse): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<CleaningWorkerRequest>) => {
  const req = event.data;
  try {
    switch (req.type) {
      case 'preview-clean': {
        const preview = previewCleaningOperation(
          req.dataset,
          req.rowOriginIndices,
          req.operationType,
          req.targetColumnIds,
          req.config,
        );
        post({
          type: 'preview-complete',
          requestId: req.requestId,
          preview,
        });
        break;
      }

      case 'run-pipeline': {
        const result = runCleaningPipeline(
          req.originalDataset,
          req.steps,
          req.pointer,
        );
        post({
          type: 'pipeline-complete',
          requestId: req.requestId,
          result,
        });
        break;
      }

      case 'suggest-fixes': {
        const suggestions = suggestCleaningFixes(req.dataset);
        post({
          type: 'suggestions-complete',
          requestId: req.requestId,
          suggestions,
        });
        break;
      }
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Cleaning worker error.',
    });
  }
};
