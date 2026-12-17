/// <reference lib="webworker" />

import { profileColumnStorage } from '../engine/profile/profiler';
import type { ProfileWorkerRequest, ProfileWorkerResponse } from './messages';

function post(msg: ProfileWorkerResponse): void {
  self.postMessage(msg);
}

self.onmessage = (event: MessageEvent<ProfileWorkerRequest>) => {
  const req = event.data;
  try {
    if (req.type === 'profile-column') {
      const profile = profileColumnStorage(
        req.datasetId,
        req.columnId,
        req.storage,
        (percent, processedRows) => {
          post({
            type: 'progress',
            requestId: req.requestId,
            percent,
            processedRows,
          });
        },
      );
      post({
        type: 'profile-complete',
        requestId: req.requestId,
        profile,
      });
    }
  } catch (err) {
    post({
      type: 'error',
      requestId: req.requestId,
      message: err instanceof Error ? err.message : 'Column profiling failed.',
    });
  }
};
