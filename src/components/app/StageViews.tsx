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
  'merge' | 'validate',
  {
    stepTag: string;
    title: string;
    summary: string;
    capabilities: string[];
    ctaLabel: string;
    targetNav: WorkbenchNavId;
  }
> = {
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
    ctaLabel: 'Compare two files now',
    targetNav: 'reconcile',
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
            <Pill tone="accent">Coming in the next release</Pill>
          </div>
          <h1 className="mt-2 text-h2 text-[var(--ink)]">{details.title}</h1>
          <p className="mt-2 max-w-[58ch] text-[15px] leading-relaxed text-[var(--ink-2)]">
            {details.summary}
          </p>
        </div>
      </div>

      <div className="grid auto-rows-auto gap-4 lg:grid-cols-3">
        <Card radius="lg" elevation={1} padding="lg" className="lg:col-span-2">
          <p className="text-label-subtle">Planned operation spec</p>
          <ul className="mt-4 space-y-3">
            {details.capabilities.map((cap) => (
              <li
                key={cap}
                className="flex items-start gap-3 text-[15px] text-[var(--ink)]"
              >
                <span
                  aria-hidden="true"
                  className="mt-2 h-2 w-2 shrink-0 rounded-full bg-[var(--lime)]"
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
            <Button variant="ghost" size="md" onClick={() => setActiveNav('home')}>
              Back to Home
            </Button>
          </div>
        </Card>

        <Card radius="lg" elevation={1} surface="subtle" padding="lg">
          <p className="text-label-subtle">Connectors & flows (in build)</p>
          <div className="mt-4 space-y-3 text-[14px]">
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--ink)]">REST API connector</span>
                <Badge tone="neutral" showIcon={false}>In build</Badge>
              </div>
              <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                Coming in the next release: read-only JSON endpoint connector mapped into DatasetVersion stores.
              </p>
            </div>
            <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[var(--ink)]">Folder Watch connector</span>
                <Badge tone="neutral" showIcon={false}>In build</Badge>
              </div>
              <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                Coming in the next release: browser File System Access polling for local drop folders.
              </p>
            </div>
          </div>
        </Card>
      </div>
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
          <div className="min-w-0">
            <p className="text-[15px] font-medium text-[var(--ink)]">
              Account, billing &amp; team workspace
            </p>
            <p className="text-[14px] text-[var(--text-2)]">
              Manage your 14-day Pro trial, Paddle billing, integer usage counters, Shared Library roles, or send direct feedback.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useWorkbenchStore.getState().setActiveNav('account')}
            >
              Account
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useWorkbenchStore.getState().setActiveNav('billing')}
            >
              Billing
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => useWorkbenchStore.getState().setActiveNav('team')}
            >
              Team library
            </Button>
          </div>
        </div>
      </Card>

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
