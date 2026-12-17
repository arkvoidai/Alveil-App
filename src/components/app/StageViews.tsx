import { Link } from 'react-router-dom';
import {
  ArrowRight,
  FileSpreadsheet,
  HelpCircle,
  Lock,
  Table2,
  Trash2,
} from 'lucide-react';
import { useWorkbenchStore, type WorkbenchNavId } from '../../store/workbenchStore';
import { Badge, Button, Card, Kbd, Pill, Segmented, toast } from '../ui';

const IN_BUILD_DETAILS: Record<
  'clean' | 'reconcile' | 'merge' | 'validate' | 'results' | 'export' | 'recipes',
  {
    stepTag: string;
    title: string;
    summary: string;
    capabilities: string[];
    ctaLabel: string;
    targetNav: WorkbenchNavId;
  }
> = {
  clean: {
    stepTag: 'Clean',
    title: 'Clean & Normalize Columns',
    summary:
      'Standardize whitespace, case, mixed date formats, leading zeros, and currency symbols with an undoable step log.',
    capabilities: [
      'Trim leading and trailing spaces across selected key columns',
      'Normalize ISO, slash, and month-text dates to a single target format',
      'Strip currency marks while keeping raw original values recoverable',
    ],
    ctaLabel: 'Inspect columns in Explorer',
    targetNav: 'explorer',
  },
  reconcile: {
    stepTag: 'Compare',
    title: 'Two-File Key & Amount Matching',
    summary:
      'Align your first file and second file on normalized keys, apply numeric tolerances, and classify every row into clear audit outcomes.',
    capabilities: [
      'Multi-column key matching (case, whitespace, punctuation)',
      'Exact and penny-tolerance amount comparisons inside Web Workers',
      'Clear row outcomes: Match, Differs, Only in first file, Only in second file, Duplicate, Ambiguous, Missing key',
    ],
    ctaLabel: 'Open loaded files in Explorer',
    targetNav: 'explorer',
  },
  merge: {
    stepTag: 'Combine',
    title: 'Join & Consolidate Tables',
    summary:
      'Combine matched ledger and bank export columns into a single wide table while flagging duplicate or unmapped keys.',
    capabilities: [
      'Left, inner, and full outer deterministic joins on normalized keys',
      'Clear audit trail columns showing the source file and original row number',
      'Zero silent row drops when duplicate keys appear',
    ],
    ctaLabel: 'Prepare tables in Add files',
    targetNav: 'import',
  },
  validate: {
    stepTag: 'Check',
    title: 'Schema & Integrity Rules',
    summary:
      'Verify required fields, uniqueness constraints, numeric bounds, and pattern checks before releasing finance or ops exports.',
    capabilities: [
      'Detect empty identifiers and duplicate invoice numbers per column',
      'Isolate mixed value types flagged by the Explorer column profile',
      'Export machine-readable validation issue summaries',
    ],
    ctaLabel: 'Inspect column types in Explorer',
    targetNav: 'explorer',
  },
  results: {
    stepTag: 'Results',
    title: 'Discrepancy Audit & Drill-Down',
    summary:
      'Review side-by-side differences, filter by outcome category, and trace every variance back to its source row numbers.',
    capabilities: [
      'Category counters for Match, Differs, Only in first/second file, Duplicate, Ambiguous, Missing key',
      'Side-by-side cell delta inspection including numeric variance',
      'Accessible hatch patterns paired with category badges for clear visual distinction',
    ],
    ctaLabel: 'Add files to prepare data',
    targetNav: 'import',
  },
  export: {
    stepTag: 'Export',
    title: 'Defensible Audit Exports',
    summary:
      'Generate CSV, XLSX, and JSON comparison workbooks accompanied by an explicit audit trail of steps and match rules.',
    capabilities: [
      'Separated outcome tabs or filtered discrepancy exports',
      'Includes step history and match tolerance parameters',
      'Built completely in browser memory with zero server upload',
    ],
    ctaLabel: 'Return to Explorer',
    targetNav: 'explorer',
  },
  recipes: {
    stepTag: 'Saved steps',
    title: 'Reusable Cleaning & Match Steps',
    summary:
      'Save repeatable cleaning and key-mapping steps as portable templates for recurring month-end close cycles.',
    capabilities: [
      'Stores column rules and tolerances without ever storing spreadsheet rows',
      'Optional account sync only for saved step definitions via sign-in',
      'Replayable across updated monthly CSV and XLSX exports',
    ],
    ctaLabel: 'Inspect loaded schemas',
    targetNav: 'explorer',
  },
};

export function WorkspaceOverviewView() {
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);

  const loaded = datasetOrder
    .map((id) => datasets[id])
    .filter((d): d is NonNullable<typeof d> => Boolean(d));

  const totalRows = loaded.reduce((sum, d) => sum + d.rowCount, 0);
  const totalCols = loaded.reduce((sum, d) => sum + d.meta.columns.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-label-subtle">Workspace</p>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Local Session State
          </h1>
          <p className="mt-1.5 max-w-[58ch] text-[15px] text-[var(--text-2)]">
            Everything in this workspace lives strictly in browser memory. Add spreadsheets, inspect column profiles, or load sample data.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5 shrink-0">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              loadSampleData();
              setActiveNav('explorer');
              toast('Sample files loaded', {
                description: 'Sample data. Nothing is uploaded.',
                tone: 'success',
              });
            }}
          >
            Load sample data
          </Button>
          <Button
            variant="primary"
            size="sm"
            trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={() => setActiveNav('import')}
          >
            Add files
          </Button>
        </div>
      </div>

      <div className="grid auto-rows-auto gap-4 sm:grid-cols-3">
        <Card radius="md" elevation={1} padding="md">
          <p className="text-label-subtle">Loaded files</p>
          <p className="mt-2 font-display text-[28px] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {loaded.length}
          </p>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Stored in columnar browser memory
          </p>
        </Card>
        <Card radius="md" elevation={1} padding="md">
          <p className="text-label-subtle">Total rows in memory</p>
          <p className="mt-2 font-display text-[28px] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {totalRows.toLocaleString()}
          </p>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Virtual scrolling ready up to 100k+
          </p>
        </Card>
        <Card radius="md" elevation={1} padding="md">
          <p className="text-label-subtle">Detected columns</p>
          <p className="mt-2 font-display text-[28px] font-semibold tracking-tight text-[var(--ink)] tabular-nums">
            {totalCols.toLocaleString()}
          </p>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Keyed by stable internal IDs
          </p>
        </Card>
      </div>

      {loaded.length === 0 ? (
        <Card radius="lg" elevation={1} surface="subtle" padding="lg">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <h2 className="text-[18px] font-medium text-[var(--ink)]">
                No files loaded yet
              </h2>
              <p className="mt-1 text-[15px] text-[var(--text-2)]">
                Drop CSV, TSV, or XLSX files on Add files, or load the 300-row sample pair.
              </p>
            </div>
            <Button
              variant="primary"
              size="md"
              trailingIcon={<ArrowRight className="h-4 w-4" />}
              onClick={() => setActiveNav('import')}
            >
              Go to Add files
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-3">
          <p className="text-label-subtle">Active in-memory tables</p>
          <div className="grid auto-rows-auto gap-3 md:grid-cols-2">
            {loaded.map((ds) => (
              <Card key={ds.meta.id} radius="md" elevation={1} padding="md">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileSpreadsheet
                        className="h-4 w-4 shrink-0 text-[var(--ink)]"
                        aria-hidden="true"
                      />
                      <span className="truncate font-medium text-[15px] text-[var(--ink)]">
                        {ds.meta.sourceFilename}
                      </span>
                      {ds.meta.provenance.importedVia === 'sample' && (
                        <Badge tone="accent" showIcon={false}>
                          Sample data. Nothing is uploaded.
                        </Badge>
                      )}
                    </div>
                    <p className="mt-1 text-[14px] text-[var(--text-2)]">
                      {ds.meta.sheetName ? `Sheet: ${ds.meta.sheetName} · ` : ''}
                      {ds.rowCount.toLocaleString()} rows · {ds.meta.columns.length} columns
                    </p>
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setActiveDatasetId(ds.meta.id);
                      setActiveNav('explorer');
                    }}
                  >
                    Explore
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SoonStageView({
  stage,
}: {
  stage: keyof typeof IN_BUILD_DETAILS;
}) {
  const details = IN_BUILD_DETAILS[stage];
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <p className="text-label-subtle">{details.stepTag}</p>
            <Pill tone="accent">In build</Pill>
          </div>
          <h1 className="mt-2 text-h2 text-[var(--ink)]">{details.title}</h1>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-[var(--text-2)]">
            {details.summary}
          </p>
        </div>
      </div>

      <Card radius="lg" elevation={1} padding="lg">
        <p className="text-label-subtle">Planned capabilities</p>
        <ul className="mt-4 space-y-3">
          {details.capabilities.map((cap) => (
            <li
              key={cap}
              className="flex items-start gap-3 text-[15px] text-[var(--ink)]"
            >
              <span
                aria-hidden="true"
                className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--lime)] ring-1 ring-[var(--ink)]/20"
              />
              <span className="min-w-0 wrap-anywhere">{cap}</span>
            </li>
          ))}
        </ul>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-5">
          <Button
            variant="primary"
            size="md"
            trailingIcon={<ArrowRight className="h-4 w-4" />}
            onClick={() =>
              setActiveNav(
                datasetOrder.length > 0 ? details.targetNav : 'import',
              )
            }
          >
            {datasetOrder.length > 0 ? details.ctaLabel : 'Add files first'}
          </Button>
          <Button variant="ghost" size="md" onClick={() => setActiveNav('import')}>
            Back to Add files
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function SettingsView({
  onRequestClearWorkspace,
}: {
  onRequestClearWorkspace: () => void;
}) {
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const setUiMode = useWorkbenchStore((s) => s.setUiMode);
  const railCollapsed = useWorkbenchStore((s) => s.railCollapsed);
  const toggleRailCollapsed = useWorkbenchStore((s) => s.toggleRailCollapsed);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);

  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line)] pb-5">
        <p className="text-label-subtle">Preferences & privacy</p>
        <h1 className="mt-1.5 text-h2 text-[var(--ink)]">Workspace Settings</h1>
        <p className="mt-1.5 max-w-[58ch] text-[15px] text-[var(--text-2)]">
          Only interface preferences (Guided vs Advanced mode and sidebar width) are saved locally. Imported spreadsheets and cell values never touch disk storage.
        </p>
      </div>

      <div className="grid auto-rows-auto gap-4 md:grid-cols-2">
        <Card radius="md" elevation={1} padding="md">
          <h2 className="text-[17px] font-medium text-[var(--ink)]">
            Guidance mode
          </h2>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Guided mode highlights plain explanations and keeps CSV overrides streamlined. Advanced mode reveals full parser controls.
          </p>
          <div className="mt-4">
            <Segmented
              ariaLabel="Guidance mode"
              value={uiMode}
              onChange={(val) => setUiMode(val)}
              options={[
                { value: 'guided', label: 'Guided' },
                { value: 'advanced', label: 'Advanced' },
              ]}
            />
          </div>
        </Card>

        <Card radius="md" elevation={1} padding="md">
          <h2 className="text-[17px] font-medium text-[var(--ink)]">
            Navigation layout
          </h2>
          <p className="mt-1 text-[14px] text-[var(--text-2)]">
            Collapse the desktop sidebar rail to 64px to give wider columns extra horizontal space inside the Explorer grid.
          </p>
          <div className="mt-4">
            <Button variant="secondary" size="sm" onClick={toggleRailCollapsed}>
              {railCollapsed ? 'Expand sidebar rail' : 'Collapse sidebar rail'}
            </Button>
          </div>
        </Card>
      </div>

      <Card radius="md" elevation={1} surface="subtle" padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--ink)]" aria-hidden="true" />
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-[var(--ink)]">
                In-memory workspace ({datasetOrder.length} file{datasetOrder.length === 1 ? '' : 's'} active)
              </p>
              <p className="text-[14px] text-[var(--text-2)]">
                Closing this browser tab wipes every imported table immediately. You can also purge memory now.
              </p>
            </div>
          </div>
          <Button
            variant="quiet-danger"
            size="sm"
            leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={onRequestClearWorkspace}
          >
            Clear workspace
          </Button>
        </div>
      </Card>
    </div>
  );
}

export function HelpView() {
  return (
    <div className="space-y-6">
      <div className="border-b border-[var(--line)] pb-5">
        <p className="text-label-subtle">Workbench reference</p>
        <h1 className="mt-1.5 text-h2 text-[var(--ink)]">Help & Shortcuts</h1>
        <p className="mt-1.5 max-w-[58ch] text-[15px] text-[var(--text-2)]">
          Keyboard navigation, file safety limits, and reference documentation.
        </p>
      </div>

      <div className="grid auto-rows-auto gap-4 md:grid-cols-2">
        <Card radius="md" elevation={1} padding="md">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[var(--ink)]" aria-hidden="true" />
            <h2 className="text-[17px] font-medium text-[var(--ink)]">
              Keyboard shortcuts
            </h2>
          </div>
          <dl className="mt-4 space-y-3 text-[14px]">
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-2)]">Open Command Palette</dt>
              <dd className="flex items-center gap-1">
                <Kbd>⌘</Kbd>
                <Kbd>K</Kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-2)]">Navigate Explorer grid cells</dt>
              <dd className="flex items-center gap-1">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <Kbd>←</Kbd>
                <Kbd>→</Kbd>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt className="text-[var(--text-2)]">Copy active cell value</dt>
              <dd className="flex items-center gap-1">
                <Kbd>⌘</Kbd>
                <Kbd>C</Kbd>
              </dd>
            </div>
          </dl>
        </Card>

        <Card radius="md" elevation={1} padding="md">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-[var(--ink)]" aria-hidden="true" />
            <h2 className="text-[17px] font-medium text-[var(--ink)]">
              Specification guides
            </h2>
          </div>
          <div className="mt-4 flex flex-col gap-2">
            <Link
              to="/formats"
              className="flex min-h-[44px] items-center justify-between rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 text-[14px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
            >
              <span>Supported formats & formula handling</span>
              <ArrowRight className="h-4 w-4 text-[var(--text-2)]" />
            </Link>
            <Link
              to="/limitations"
              className="flex min-h-[44px] items-center justify-between rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 text-[14px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
            >
              <span>Known browser limits & ZIP guard</span>
              <ArrowRight className="h-4 w-4 text-[var(--text-2)]" />
            </Link>
            <Link
              to="/security"
              className="flex min-h-[44px] items-center justify-between rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] px-3.5 text-[14px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
            >
              <span>Local-only security & privacy architecture</span>
              <ArrowRight className="h-4 w-4 text-[var(--text-2)]" />
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
