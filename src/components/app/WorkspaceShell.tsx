import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Command,
  Database,
  Download,
  Eraser,
  FolderUp,
  GitCompare,
  HelpCircle,
  Layers,
  Lock,
  Merge,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Settings,
  ShieldCheck,
  Sparkles,
  Table2,
  Trash2,
} from 'lucide-react';
import { SITE } from '../../config/site';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';
import {
  useWorkbenchStore,
  type WorkbenchNavId,
} from '../../store/workbenchStore';
import {
  Badge,
  Button,
  Kbd,
  Modal,
  Segmented,
  Sheet,
  Tooltip,
  toast,
} from '../ui';
import { AlveilMark } from '../ui/AlveilMark';
import { CommandPalette } from './CommandPalette';
import { ImportWizardModal } from './ImportWizardModal';

interface NavItemConfig {
  id: WorkbenchNavId;
  label: string;
  icon: typeof Layers;
  inBuild?: boolean;
}

const RAIL_ITEMS: NavItemConfig[] = [
  { id: 'workspace', label: 'Workspace', icon: Layers },
  { id: 'import', label: 'Add files', icon: FolderUp },
  { id: 'explorer', label: 'Explorer', icon: Table2 },
  { id: 'clean', label: 'Clean', icon: Eraser },
  { id: 'reconcile', label: 'Compare', icon: GitCompare, inBuild: true },
  { id: 'merge', label: 'Combine', icon: Merge, inBuild: true },
  { id: 'validate', label: 'Check', icon: ShieldCheck, inBuild: true },
  { id: 'results', label: 'Results', icon: Database, inBuild: true },
  { id: 'export', label: 'Export', icon: Download, inBuild: true },
  { id: 'recipes', label: 'Saved steps', icon: Sparkles },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'help', label: 'Help', icon: HelpCircle },
];

export interface WorkspaceShellProps {
  children: ReactNode;
}

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const workspaceName = useWorkbenchStore((s) => s.workspaceName);
  const setWorkspaceName = useWorkbenchStore((s) => s.setWorkspaceName);
  const activeNav = useWorkbenchStore((s) => s.activeNav);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const setUiMode = useWorkbenchStore((s) => s.setUiMode);
  const railCollapsed = useWorkbenchStore((s) => s.railCollapsed);
  const toggleRailCollapsed = useWorkbenchStore((s) => s.toggleRailCollapsed);
  const setCommandPaletteOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);

  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const profilesByKey = useWorkbenchStore((s) => s.profilesByKey);
  const transformationHistory = useWorkbenchStore((s) => s.transformationHistory);
  const reconciliationResults = useWorkbenchStore((s) => s.reconciliationResults);
  const clearWorkspace = useWorkbenchStore((s) => s.clearWorkspace);

  useEffect(() => {
    if (editingName) {
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [editingName]);

  const startEditingName = () => {
    setDraftName(workspaceName);
    setEditingName(true);
  };

  const commitName = () => {
    setWorkspaceName(draftName);
    setEditingName(false);
  };

  const hasDatasets = datasetOrder.length > 0;
  const hasProfiles = Object.keys(profilesByKey).length > 0;
  const hasTransforms = transformationHistory.length > 0;
  const hasReconciliation = reconciliationResults.length > 0;

  const pipelineStages = [
    {
      label: 'Add files',
      done: hasDatasets,
      current: !hasDatasets && activeNav === 'import',
    },
    {
      label: 'Review',
      done: hasDatasets && hasProfiles,
      current: hasDatasets && (!hasProfiles || activeNav === 'explorer'),
    },
    {
      label: 'Clean',
      done: hasTransforms,
      current: activeNav === 'clean' || activeNav === 'validate',
    },
    {
      label: 'Compare',
      done: hasReconciliation,
      current: activeNav === 'reconcile' || activeNav === 'merge' || activeNav === 'results',
    },
    {
      label: 'Export',
      done: false,
      current: activeNav === 'export',
    },
  ];

  const handleConfirmClear = () => {
    clearWorkspace();
    setClearModalOpen(false);
    setMoreSheetOpen(false);
    toast('Workspace cleared', {
      description: 'All files and cached profiles removed from browser memory.',
      tone: 'info',
    });
  };

  return (
    <div className="min-h-dvh flex flex-col bg-[var(--ink)] text-[var(--text-on-dark)]">
      <a
        href="#workbench-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-modal)] focus:rounded-[var(--radius-control)] focus:bg-[var(--lime)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-semibold focus:text-[var(--ink)]"
      >
        Skip to workspace content
      </a>

      {/* Outer Dark Frame + Collapsible Left Rail + Topbar + Warm Paper Workspace Panel */}
      <div className="flex flex-1 min-w-0 lg:p-2 lg:gap-2">
        {/* Desktop Collapsible Left Rail (248px <-> 64px spring animation) */}
        <motion.aside
          aria-label="Workbench navigation"
          data-surface="dark"
          initial={false}
          animate={{ width: railCollapsed ? 64 : 248 }}
          transition={reducedMotion ? { duration: 0.1 } : SPRING_SNAPPY}
          className="hidden lg:flex shrink-0 flex-col justify-between overflow-hidden py-2 select-none bg-[var(--ink)]"
        >
          <div className="flex flex-col gap-3">
            {/* Brand & Rail collapse toggle */}
            <div
              className={[
                'flex items-center px-2.5',
                railCollapsed ? 'justify-center' : 'justify-between',
              ].join(' ')}
            >
              {!railCollapsed && (
                <Link
                  to="/"
                  className="inline-flex items-center gap-2 font-display text-[17px] font-semibold tracking-[-0.03em] text-[var(--text-on-dark)] whitespace-nowrap"
                >
                  <AlveilMark size={18} surface="dark" />
                  <span>{SITE.name}</span>
                </Link>
              )}
              <button
                type="button"
                aria-label={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={toggleRailCollapsed}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--slate)] hover:bg-[var(--graphite-2)] hover:text-[var(--text-on-dark)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--lime)]"
              >
                {railCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Navigation items */}
            <nav className="flex flex-col gap-0.5 px-1.5">
              {RAIL_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <Tooltip
                    key={item.id}
                    content={
                      railCollapsed
                        ? item.label
                        : item.inBuild
                          ? `${item.label} arrives in a later release`
                          : item.label
                    }
                    side="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveNav(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'group flex min-h-[40px] w-full items-center transition-colors cursor-pointer',
                        railCollapsed
                          ? 'justify-center px-0 rounded-[var(--radius-control)]'
                          : 'justify-between px-3',
                        active
                          ? railCollapsed
                            ? 'bg-[var(--graphite-2)] text-[var(--text-on-dark)] font-medium border-l-[3px] border-[var(--lime)]'
                            : 'rounded-r-[var(--radius-control)] rounded-l-[6px] bg-[var(--graphite-2)] text-[var(--text-on-dark)] font-medium border-l-[3px] border-[var(--lime)]'
                          : 'rounded-[var(--radius-control)] text-[var(--slate)] hover:bg-[var(--graphite)] hover:text-[var(--text-on-dark)]',
                      ].join(' ')}
                    >
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={[
                            'h-4 w-4 shrink-0',
                            active ? 'text-[var(--lime)]' : 'text-[var(--slate)] group-hover:text-[var(--text-on-dark)]',
                          ].join(' ')}
                          aria-hidden="true"
                        />
                        {!railCollapsed && (
                          <span className="truncate text-[14px]">{item.label}</span>
                        )}
                      </span>

                      {!railCollapsed && item.inBuild && (
                        <Badge tone="accent" surface="dark" showIcon={false} className="text-[11px] px-2 py-0.5">
                          In build
                        </Badge>
                      )}
                    </button>
                  </Tooltip>
                );
              })}
            </nav>
          </div>

          {!railCollapsed && (
            <div className="px-2">
              <div className="rounded-[var(--radius-card-md)] border border-[var(--line-dark)] bg-[var(--graphite)] p-3.5 text-[13px]">
                <div className="flex items-center gap-2 font-medium text-[var(--text-on-dark)]">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" aria-hidden="true" />
                  <span>Browser memory only</span>
                </div>
                <p className="mt-1 text-[13px] leading-snug text-[var(--text-on-dark-2)]">
                  {datasetOrder.length} file{datasetOrder.length === 1 ? '' : 's'} active in tab memory.
                </p>
              </div>
            </div>
          )}
        </motion.aside>

        {/* Right Column: Dark Topbar + Rounded Warm Paper Content Sheet */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top Bar (--ink surface) */}
          <header
            data-surface="dark"
            className="sticky top-0 z-[var(--z-nav)] bg-[var(--ink)] px-4 py-2.5 sm:px-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left: Mobile Brand + Inline Editable Workspace Name */}
              <div className="flex min-w-0 items-center gap-2.5">
                <Link
                  to="/"
                  className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] hover:bg-[var(--graphite-2)] shrink-0"
                  aria-label="ALVEIL Home"
                >
                  <AlveilMark size={18} surface="dark" />
                </Link>

                {editingName ? (
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={draftName}
                    aria-label="Workspace name"
                    onChange={(e) => setDraftName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        commitName();
                      } else if (e.key === 'Escape') {
                        setEditingName(false);
                      }
                    }}
                    className="h-10 w-48 rounded-[10px] border border-[var(--lime)] bg-[var(--graphite-2)] px-2.5 text-[14px] font-medium text-[var(--text-on-dark)] outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={startEditingName}
                    title="Click to rename workspace"
                    className="group inline-flex min-h-[44px] sm:min-h-[38px] max-w-[200px] sm:max-w-[260px] items-center gap-1.5 rounded-[10px] px-2 text-left text-[14px] font-medium text-[var(--text-on-dark)] hover:bg-[var(--graphite-2)] cursor-pointer"
                  >
                    <span className="truncate">{workspaceName}</span>
                    <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--slate)] opacity-70 transition-opacity group-hover:opacity-100" />
                  </button>
                )}

                <Tooltip
                  content="All spreadsheets, columns, and cell values live solely in this tab's memory. Nothing is uploaded or written to disk."
                  side="bottom"
                >
                  <span className="hidden sm:inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line-dark)] bg-[var(--graphite)] px-3 py-1 text-[12px] font-medium text-[var(--text-on-dark-2)]">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full bg-[var(--lime)]"
                    />
                    In-memory only. Closing this tab clears your data.
                  </span>
                </Tooltip>
              </div>

              {/* Right Controls: Guided/Advanced, Cmd+K, Clear workspace */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="hidden md:block">
                  <Segmented
                    ariaLabel="Workspace guidance mode"
                    surface="dark"
                    value={uiMode}
                    onChange={(m) => setUiMode(m)}
                    options={[
                      { value: 'guided', label: 'Guided' },
                      { value: 'advanced', label: 'Advanced' },
                    ]}
                  />
                </div>

                <Button
                  variant="secondary"
                  surface="dark"
                  size="sm"
                  leadingIcon={<Command className="h-3.5 w-3.5 text-[var(--slate)]" />}
                  onClick={() => setCommandPaletteOpen(true)}
                  aria-label="Open command palette"
                >
                  <span className="hidden sm:inline">Search</span>
                  <Kbd surface="dark" className="ml-0.5">
                    ⌘K
                  </Kbd>
                </Button>

                <Button
                  variant="ghost"
                  surface="dark"
                  size="sm"
                  disabled={datasetOrder.length === 0}
                  leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => setClearModalOpen(true)}
                >
                  <span className="hidden sm:inline">Clear workspace</span>
                </Button>
              </div>
            </div>

            {/* 5-Stage Plain Pipeline Indicator */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line-dark)] pt-2">
              <div
                aria-label="Pipeline progress"
                className="flex flex-wrap items-center gap-1.5 text-[12px]"
              >
                {pipelineStages.map((stage, idx) => (
                  <span key={stage.label} className="inline-flex items-center gap-1.5">
                    <span
                      className={[
                        'inline-flex items-center gap-1.5 rounded-[var(--radius-pill)] px-2.5 py-0.5 transition-colors',
                        stage.done
                          ? 'bg-[var(--cat-match-dark-bg)] text-[var(--lime)] font-medium'
                          : stage.current
                            ? 'bg-[var(--graphite-2)] text-[var(--text-on-dark)] font-medium border border-[var(--line-dark-strong)]'
                            : 'text-[var(--text-on-dark-2)]',
                      ].join(' ')}
                    >
                      {stage.done ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0 text-[var(--lime)]" aria-hidden="true" />
                      ) : stage.current ? (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--lime)]"
                        />
                      ) : null}
                      {stage.label}
                    </span>
                    {idx < pipelineStages.length - 1 && (
                      <span aria-hidden="true" className="text-[var(--slate)]">
                        /
                      </span>
                    )}
                  </span>
                ))}
              </div>

              <span className="sm:hidden text-[12px] text-[var(--text-on-dark-2)]">
                In-memory only
              </span>
            </div>
          </header>

          {/* Rounded Warm Paper Content Panel */}
          <main
            id="workbench-content"
            data-surface="light"
            className="flex-1 min-w-0 bg-[var(--paper)] text-[var(--text)] rounded-t-[var(--radius-card)] lg:rounded-[var(--radius-card)] px-4 py-5 pb-28 sm:px-6 lg:pb-8 overflow-x-clip"
          >
            {children}
          </main>
        </div>
      </div>

      {/* Mobile Bottom Tab Bar (Solid --ink with 3px --lime active top indicator) */}
      <nav
        aria-label="Mobile workbench navigation"
        data-surface="dark"
        className="lg:hidden fixed inset-x-0 bottom-0 z-[var(--z-nav)] border-t border-[var(--line-dark)] bg-[var(--ink)] px-2 pb-[max(8px,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto grid max-w-[520px] grid-cols-5 gap-1">
          {(
            [
              { id: 'import', label: 'Add files', icon: FolderUp },
              { id: 'explorer', label: 'Explorer', icon: Table2 },
              { id: 'clean', label: 'Clean', icon: Eraser },
              { id: 'reconcile', label: 'Compare', icon: GitCompare },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeNav === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveNav(tab.id)}
                className={[
                  'flex min-h-[56px] flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[12px] font-medium cursor-pointer transition-colors',
                  active
                    ? 'border-t-[3px] border-[var(--lime)] text-[var(--text-on-dark)]'
                    : 'border-t-[3px] border-transparent text-[var(--slate)] hover:text-[var(--text-on-dark)]',
                ].join(' ')}
              >
                <Icon
                  className={['h-4 w-4 shrink-0', active ? 'text-[var(--lime)]' : ''].join(' ')}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setMoreSheetOpen(true)}
            className={[
              'flex min-h-[56px] flex-col items-center justify-center gap-1 pt-1.5 pb-1 text-[12px] font-medium cursor-pointer transition-colors',
              moreSheetOpen
                ? 'border-t-[3px] border-[var(--lime)] text-[var(--text-on-dark)]'
                : 'border-t-[3px] border-transparent text-[var(--slate)] hover:text-[var(--text-on-dark)]',
            ].join(' ')}
          >
            <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>More</span>
          </button>
        </div>
      </nav>

      {/* Mobile "More" Bottom Sheet */}
      <Sheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="Workbench"
        description="In-memory only. Closing this tab clears your data."
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--paper-2)] p-3">
            <span className="text-[14px] font-medium text-[var(--ink)]">Mode</span>
            <Segmented
              ariaLabel="Mobile guidance mode"
              value={uiMode}
              onChange={(m) => setUiMode(m)}
              options={[
                { value: 'guided', label: 'Guided' },
                { value: 'advanced', label: 'Advanced' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {RAIL_ITEMS.filter(
              (item) => !['import', 'explorer', 'clean', 'reconcile'].includes(item.id),
            ).map((item) => {
              const Icon = item.icon;
              const active = activeNav === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveNav(item.id);
                    setMoreSheetOpen(false);
                  }}
                  className={[
                    'flex min-h-[48px] items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3.5 text-left text-[14px] font-medium cursor-pointer',
                    active
                      ? 'border-[var(--ink)] bg-[var(--lime-soft)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--white)] text-[var(--ink)]',
                  ].join(' ')}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-[var(--ink)]" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.inBuild && (
                    <Badge tone="accent" showIcon={false} className="text-[11px] px-2 py-0.5">
                      In build
                    </Badge>
                  )}
                </button>
              );
            })}
          </div>

          <div className="border-t border-[var(--line)] pt-4 flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="quiet-danger"
              size="md"
              disabled={datasetOrder.length === 0}
              onClick={() => setClearModalOpen(true)}
            >
              Clear workspace
            </Button>
            <Link to="/" onClick={() => setMoreSheetOpen(false)}>
              <Button variant="ghost" size="md">
                Landing page
              </Button>
            </Link>
          </div>
        </div>
      </Sheet>

      {/* Clear Workspace Confirmation Modal */}
      <Modal
        open={clearModalOpen}
        onClose={() => setClearModalOpen(false)}
        title="Clear workspace?"
        description="This immediately deletes all loaded spreadsheets, cached column profiles, and in-memory jobs from this browser tab. Your original files on disk remain untouched."
      >
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" size="md" onClick={() => setClearModalOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="quiet-danger"
            size="md"
            leadingIcon={<Trash2 className="h-4 w-4" />}
            onClick={handleConfirmClear}
          >
            Clear memory
          </Button>
        </div>
      </Modal>

      {/* Global Cmd+K Command Palette */}
      <CommandPalette onRequestClearWorkspace={() => setClearModalOpen(true)} />

      {/* 3-Step Import Wizard */}
      <ImportWizardModal />
    </div>
  );
}
