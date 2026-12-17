import type { DatasetVersion } from '../model/DatasetVersion';
import type { Artifact, ExecContext } from '../engine/Operation';

export interface SourceConnector<Config = unknown> {
  readonly id: string;
  readonly title: string;
  readonly status: 'ready' | 'in_build' | 'concept';
  read(config: Config, ctx: ExecContext): Promise<DatasetVersion>;
}

export interface SinkConnector<Config = unknown, Output = Artifact> {
  readonly id: string;
  readonly title: string;
  readonly status: 'ready' | 'in_build' | 'concept';
  write(inputs: Readonly<Record<string, DatasetVersion>>, config: Config, ctx: ExecContext): Promise<Output>;
}

/**
 * Reserved connector contract for scheduled API polling sources (in build).
 */
export interface ApiSourceConfig {
  readonly endpointLabel: string;
  readonly method: 'GET' | 'POST';
}

/**
 * Reserved connector contract for local watched folder sources (concept).
 */
export interface FolderSourceConfig {
  readonly directoryLabel: string;
  readonly pattern: string;
}

export const IN_BUILD_CONNECTORS = [
  {
    id: 'connector.api',
    title: 'REST API Source',
    status: 'in_build' as const,
    summary: 'Pull typed JSON or CSV pages from external endpoints inside browser workers.',
  },
  {
    id: 'connector.folder',
    title: 'Folder Watch Source',
    status: 'concept' as const,
    summary: 'Select a local folder handle to auto-ingest new periodic exports without uploading.',
  },
] as const;
