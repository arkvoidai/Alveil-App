import { OperationRegistry } from '../engine/OperationRegistry';
import { combineAppendOperation } from '../ops/combineAppendOp';
import { combineJoinOperation } from '../ops/combineJoinOp';
import { combineMergeOperation } from '../ops/combineMergeOp';
import { transformAggregateOperation } from '../ops/transformAggregateOp';
import { transformComputeOperation } from '../ops/transformComputeOp';
import { transformFilterOperation } from '../ops/transformFilterOp';
import { transformLookupOperation } from '../ops/transformLookupOp';
import { transformSortOperation } from '../ops/transformSortOp';
import { exportCsvOperation, exportXlsxOperation } from './exportOps';
import { ingestFileOperation } from './ingestOp';
import { prepareOperations } from './prepareOps';
import { profileDatasetOperation } from './profileOp';
import { reconcileMatchOperation } from './reconcileOp';
import { validateRulesOperation } from '../validation/validateRulesOp';

export interface ReservedOperationDescriptor {
  readonly id: string;
  readonly category: 'combine' | 'check';
  readonly title: string;
  readonly status: 'in_build';
  readonly description: string;
}

export const RESERVED_IN_BUILD_OPERATIONS: readonly ReservedOperationDescriptor[] = [];

export function createDefaultRegistry(): OperationRegistry {
  const registry = new OperationRegistry();
  registry.register(ingestFileOperation);
  registry.register(profileDatasetOperation);
  for (const op of prepareOperations) {
    registry.register(op);
  }
  registry.register(combineAppendOperation);
  registry.register(combineJoinOperation);
  registry.register(combineMergeOperation);
  registry.register(transformFilterOperation);
  registry.register(transformSortOperation);
  registry.register(transformAggregateOperation);
  registry.register(transformLookupOperation);
  registry.register(transformComputeOperation);
  registry.register(reconcileMatchOperation);
  registry.register(validateRulesOperation);
  registry.register(exportXlsxOperation);
  registry.register(exportCsvOperation);
  return registry;
}

export const defaultRegistry = createDefaultRegistry();
