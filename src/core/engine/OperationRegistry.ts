import { PlatformError } from '../model/types';
import type { DatasetVersion } from '../model/DatasetVersion';
import type {
  ExecContext,
  OperationCategory,
  OperationDefinition,
  OperationOutputs,
} from './Operation';

export class OperationRegistry {
  private readonly ops = new Map<string, OperationDefinition<unknown, OperationOutputs>>();

  public register<C, O extends OperationOutputs>(
    definition: OperationDefinition<C, O>,
  ): this {
    if (this.ops.has(definition.id)) {
      throw new Error(`Operation "${definition.id}" is already registered.`);
    }
    this.ops.set(
      definition.id,
      definition as unknown as OperationDefinition<unknown, OperationOutputs>,
    );
    return this;
  }

  public registerOrReplace<C, O extends OperationOutputs>(
    definition: OperationDefinition<C, O>,
  ): this {
    this.ops.set(
      definition.id,
      definition as unknown as OperationDefinition<unknown, OperationOutputs>,
    );
    return this;
  }

  public get(id: string): OperationDefinition<unknown, OperationOutputs> | undefined {
    return this.ops.get(id);
  }

  public require(id: string): OperationDefinition<unknown, OperationOutputs> {
    const found = this.ops.get(id);
    if (!found) {
      throw new PlatformError({
        code: 'UNKNOWN_OPERATION',
        title: 'Operation not registered',
        whatHappened: `No registered operation matches "${id}".`,
        whatIsUntouched: 'Your workspace datasets and history remain unchanged.',
        nextStep: 'Verify the operation identifier or register the module before executing.',
      });
    }
    return found;
  }

  public has(id: string): boolean {
    return this.ops.has(id);
  }

  public list(category?: OperationCategory): OperationDefinition<unknown, OperationOutputs>[] {
    const all = Array.from(this.ops.values());
    return category ? all.filter((op) => op.category === category) : all;
  }

  public validateConfig(id: string, rawConfig: unknown): unknown {
    const op = this.require(id);
    const parsed = op.configSchema.safeParse(rawConfig);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      const pathStr =
        firstIssue && firstIssue.path.length > 0 ? `${firstIssue.path.join('.')}: ` : '';
      const issueMsg = firstIssue ? `${pathStr}${firstIssue.message}` : 'Invalid operation configuration.';
      throw new PlatformError({
        code: 'INVALID_CONFIG',
        title: 'Invalid operation settings',
        whatHappened: `${op.title} rejected the supplied configuration (${issueMsg}).`,
        whatIsUntouched: 'Your current dataset version and ledger history were not changed.',
        nextStep: 'Review the highlighted inputs and re-run with valid parameters.',
      });
    }
    return parsed.data;
  }

  public async plan(
    id: string,
    inputs: Readonly<Record<string, DatasetVersion>>,
    rawConfig: unknown,
    ctx: ExecContext,
  ): Promise<import('./Operation').OperationPlan> {
    const op = this.require(id);
    const validConfig = this.validateConfig(id, rawConfig);
    ctx.assertNotAborted();
    if (op.plan) {
      return op.plan(inputs, validConfig, ctx);
    }
    const firstInput = Object.values(inputs)[0];
    const rows = firstInput?.rowCount ?? 0;
    return {
      estimatedOutputRows: rows,
      estimatedMemoryBytes: firstInput?.estimateMemoryBytes() ?? 0,
      warnings: [],
    };
  }

  public async preview(
    id: string,
    inputs: Readonly<Record<string, DatasetVersion>>,
    rawConfig: unknown,
    ctx: ExecContext,
  ): Promise<import('./Operation').OperationPreview> {
    const op = this.require(id);
    const validConfig = this.validateConfig(id, rawConfig);
    ctx.assertNotAborted();
    if (op.preview) {
      return op.preview(inputs, validConfig, ctx);
    }
    const outputs = await op.execute(inputs, validConfig, ctx);
    const outVer = outputs.versions ? Object.values(outputs.versions)[0] : undefined;
    return {
      previewDataset: outVer,
      totalOutputRows: outVer?.rowCount ?? 0,
      warnings: [],
      summary: outputs.summary ?? op.title,
      report: outputs.report,
    };
  }

  public explain(id: string, config: unknown, summary?: string): string {
    const op = this.require(id);
    if (op.explain) {
      return op.explain(config, summary);
    }
    return summary || op.description || op.title;
  }

  public async execute(
    id: string,
    inputs: Readonly<Record<string, DatasetVersion>>,
    rawConfig: unknown,
    ctx: ExecContext,
  ): Promise<OperationOutputs> {
    const op = this.require(id);
    const validConfig = this.validateConfig(id, rawConfig);
    ctx.assertNotAborted();
    return op.execute(inputs, validConfig, ctx);
  }
}
