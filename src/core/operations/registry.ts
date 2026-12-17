import { OperationRegistry } from '../engine/OperationRegistry';
import { exportCsvOperation, exportXlsxOperation } from './exportOps';
import { ingestFileOperation } from './ingestOp';
import { prepareOperations } from './prepareOps';
import { profileDatasetOperation } from './profileOp';
import { reconcileMatchOperation } from './reconcileOp';

export interface ReservedOperationDescriptor {
  readonly id: string;
  readonly category: 'combine' | 'check';
  readonly title: string;
  readonly status: 'in_build';
  readonly description: string;
}

export const RESERVED_IN_BUILD_OPERATIONS: readonly ReservedOperationDescriptor[] = [
  {
    id: 'combine.merge',
    category: 'combine',
    title: 'Join & append datasets',
    status: 'in_build',
    description:
      'Match-key left/inner joins and multi-file vertical appends with full parent lineage tracking.',
  },
  {
    id: 'check.validate',
    category: 'check',
    title: 'Rule & schema validation',
    status: 'in_build',
    description:
      'Non-null, range, uniqueness, and cross-column formula invariants outputting structured pass/fail subsets.',
  },
];

export function createDefaultRegistry(): OperationRegistry {
  const registry = new OperationRegistry();
  registry.register(ingestFileOperation);
  registry.register(profileDatasetOperation);
  for (const op of prepareOperations) {
    registry.register(op);
  }
  registry.register(reconcileMatchOperation);
  registry.register(exportXlsxOperation);
  registry.register(exportCsvOperation);
  return registry;
}

export const defaultRegistry = createDefaultRegistry();
