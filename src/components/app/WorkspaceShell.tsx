import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Database,
  Download,
  Eraser,
  FileCheck2,
  FolderUp,
  GitCompare,
  HardDrive,
  HelpCircle,
  Home,
  Lock,
  Merge,
  MessageSquare,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Trash2,
  UserCheck,
  Users,
  Wallet,
  Workflow,
} from 'lucide-react';
import { countOpenIssuesBySeverity } from '../../core/issues/issueBuilders';
import { getPlanDefinition } from '../../config/plans';
import { SITE } from '../../config/site';
import { SPRING_SNAPPY, usePrefersReducedMotion } from '../../design/motion';
import { useAccountStore } from '../../store/accountStore';
import {
  useWorkbenchStore,
  type WorkbenchNavId,
} from '../../store/workbenchStore';
import {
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
  icon: typeof Home;
}

const PRIMARY_NAV_ITEMS: NavItemConfig[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'import', label: 'Add files', icon: FolderUp },
  { id: 'explorer', label: 'Explorer', icon: Table2 },
  { id: 'clean', label: 'Clean', icon: Eraser },
  { id: 'validate', label: 'Check', icon: ShieldCheck },
  { id: 'issues', label: 'Issues', icon: AlertCircle },
  { id: 'transform', label: 'Transform', icon: SlidersHorizontal },
  { id: 'combine', label: 'Combine', icon: Merge },
  { id: 'reconcile', label: 'Compare', icon: GitCompare },
  { id: 'workflows', label: 'Workflows', icon: Workflow },
  { id: 'reports', label: 'Reports', icon: FileCheck2 },
  { id: 'projects', label: 'Projects', icon: HardDrive },
  { id: 'results', label: 'Results', icon: Database },
  { id: 'export', label: 'Export', icon: Download },
  { id: 'recipes', label: 'Saved steps', icon: Sparkles },
];

const UTILITY_NAV_ITEMS: NavItemConfig[] = [
  { id: 'team', label: 'Team library', icon: Users },
  { id: 'account', label: 'Account', icon: UserCheck },
  { id: 'billing', label: 'Billing', icon: Wallet },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'help', label: 'Help', icon: HelpCircle },
];

const ALL_RAIL_ITEMS: NavItemConfig[] = [
  ...PRIMARY_NAV_ITEMS,
  ...UTILITY_NAV_ITEMS,
];

function useIsKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const checkViewport = () => {
      const vv = window.visualViewport;
      if (vv && window.innerHeight - vv.height > 150) {
        setKeyboardOpen(true);
        return;
      }
      const active = document.activeElement;
      const isTextInput =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement;
      if (!isTextInput) {
        setKeyboardOpen(false);
      }
    };

    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        if (target.type !== 'checkbox' && target.type !== 'radio' && target.type !== 'file') {
          setKeyboardOpen(true);
        }
      }
    };

    const onFocusOut = () => {
      window.setTimeout(checkViewport, 80);
    };

    window.visualViewport?.addEventListener('resize', checkViewport);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);

    return () => {
      window.visualViewport?.removeEventListener('resize', checkViewport);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('focusout', onFocusOut);
    };
  }, []);

  return keyboardOpen;
}

export interface WorkspaceShellProps {
  children: ReactNode;
}

export function WorkspaceShell({ children }: WorkspaceShellProps) {
  const reducedMotion = usePrefersReducedMotion();
  const isKeyboardOpen = useIsKeyboardOpen();

  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [newOpModalOpen, setNewOpModalOpen] = useState(false);
  const [privacyModalOpen, setPrivacyModalOpen] = useState(false);
  const [workspaceSheetOpen, setWorkspaceSheetOpen] = useState(false);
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
  const cleaningByDatasetId = useWorkbenchStore((s) => s.cleaningByDatasetId);
  const reconciliationResults = useWorkbenchStore((s) => s.reconciliationResults);
  const compareRuns = useWorkbenchStore((s) => s.compareRuns);
  const issues = useWorkbenchStore((s) => s.issues);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const clearWorkspace = useWorkbenchStore((s) => s.clearWorkspace);
  const openIssuesCount = countOpenIssuesBySeverity(issues).totalOpen;

  const entitlement = useAccountStore((s) => s.entitlement);
  const trialDaysLeft = useAccountStore((s) => s.trialDaysLeft());
  const sessionExpiredNotice = useAccountStore((s) => s.sessionExpiredNotice);
  const setFeedbackOpen = useAccountStore((s) => s.setFeedbackOpen);

  // Sync Obsidian dark theme onto <html> so portals (Modal, Sheet, Toast, CommandPalette) inherit dark tokens without affecting /
  useEffect(() => {
    const root = document.documentElement;
    const prevTheme = root.dataset.theme;
    root.dataset.theme = 'obsidian';
    return () => {
      if (prevTheme === undefined) {
        delete root.dataset.theme;
      } else {
        root.dataset.theme = prevTheme;
      }
    };
  }, []);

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
  const hasTransforms = Object.values(cleaningByDatasetId).some(
    (h) => h.pointer >= 0,
  );
  const hasReconciliation =
    reconciliationResults.length > 0 || compareRuns.length > 0;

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
      current: activeNav === 'clean' || activeNav === 'transform' || activeNav === 'validate',
    },
    {
      label: 'Compare',
      done: hasReconciliation,
      current: activeNav === 'reconcile' || activeNav === 'combine' || activeNav === 'merge' || activeNav === 'results',
    },
    {
      label: 'Export',
      done: false,
      current: activeNav === 'export',
    },
  ];

  const activePlan = getPlanDefinition(entitlement.plan);

  const handleConfirmClear = () => {
    clearWorkspace();
    setClearModalOpen(false);
    setMoreSheetOpen(false);
    setWorkspaceSheetOpen(false);
    toast('Workspace cleared', {
      description: 'All files and cached profiles removed from browser memory.',
      tone: 'info',
    });
  };

  const isNavActive = (id: WorkbenchNavId) =>
    activeNav === id ||
    (id === 'home' && activeNav === 'workspace') ||
    (id === 'combine' && activeNav === 'merge');

  return (
    <div
      data-theme="obsidian"
      data-surface="dark"
      className="min-h-dvh flex flex-col bg-[var(--canvas)] text-[var(--ink)]"
    >
      <a
        href="#workbench-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-modal)] focus:rounded-[var(--radius-control)] focus:bg-[var(--lime)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-semibold focus:text-[var(--lime-ink)]"
      >
        Skip to workspace content
      </a>

      {/* MOBILE TOP BAR (< 1024px): Single 56px bar + 3px segmented lime progress strip */}
      <header className="lg:hidden sticky top-0 z-[var(--z-nav)] bg-[var(--canvas)]/95 backdrop-blur-xl border-b border-[var(--line)]">
        <div className="flex h-[56px] items-center justify-between gap-2 px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Link
              to="/"
              aria-label="ALVEIL landing page"
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] hover:bg-[var(--surface-2)]"
            >
              <AlveilMark size={20} surface="dark" />
            </Link>
            <button
              type="button"
              onClick={() => {
                setDraftName(workspaceName);
                setWorkspaceSheetOpen(true);
              }}
              className="inline-flex min-h-[44px] min-w-0 max-w-[175px] items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface)] px-3 text-left text-[14px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)] cursor-pointer"
              aria-label={`Workspace options for ${workspaceName}`}
            >
              <span className="truncate">{workspaceName}</span>
              <Pencil className="h-3 w-3 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Search files and actions"
              className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Search className="h-4.5 w-4.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setPrivacyModalOpen(true)}
              aria-label="Local · data stays in browser memory"
              className="inline-flex h-11 items-center gap-1.5 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[12px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-[var(--lime)]" aria-hidden="true" />
              <span>Local</span>
            </button>
          </div>
        </div>

        {/* 3px segmented progress strip directly below mobile top bar */}
        <div
          aria-label="Workspace workflow progress"
          className="grid h-[3px] grid-cols-5 gap-0.5 bg-[var(--canvas)] px-3 pb-0.5"
        >
          {pipelineStages.map((stage) => (
            <span
              key={stage.label}
              title={stage.label}
              className={[
                'block h-full rounded-[var(--radius-pill)] transition-colors',
                stage.done
                  ? 'bg-[var(--lime)]'
                  : stage.current
                    ? 'bg-[var(--ink)]/55'
                    : 'bg-[var(--line-strong)]',
              ].join(' ')}
            />
          ))}
        </div>
      </header>

      {/* DESKTOP & MAIN WORKSPACE FRAME */}
      <div className="flex flex-1 min-w-0 lg:p-3 lg:gap-3">
        {/* Desktop Floating Left Rail (72px collapsed <-> 248px expanded) */}
        <motion.aside
          aria-label="Workbench navigation"
          initial={false}
          animate={{ width: railCollapsed ? 72 : 248 }}
          transition={reducedMotion ? { duration: 0.1 } : SPRING_SNAPPY}
          className="hidden lg:flex shrink-0 flex-col justify-between overflow-hidden rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] py-3.5 select-none shadow-[var(--shadow-2)] sticky top-3 h-[calc(100dvh-24px)]"
        >
          <div className="flex flex-col gap-3 min-h-0 overflow-y-auto">
            {/* Brand & Rail Toggle */}
            <div
              className={[
                'flex items-center px-3',
                railCollapsed ? 'justify-center' : 'justify-between',
              ].join(' ')}
            >
              {!railCollapsed && (
                <Link
                  to="/"
                  className="inline-flex items-center gap-2.5 font-display text-[17px] font-semibold tracking-[-0.03em] text-[var(--ink)] whitespace-nowrap"
                >
                  <AlveilMark size={20} surface="dark" />
                  <span>{SITE.name}</span>
                </Link>
              )}
              <button
                type="button"
                aria-label={railCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                onClick={toggleRailCollapsed}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--lime)]"
              >
                {railCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4" />
                ) : (
                  <PanelLeftClose className="h-4 w-4" />
                )}
              </button>
            </div>

            {/* Navigation Groups */}
            <nav className="flex flex-col gap-0.5 px-2">
              {ALL_RAIL_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = isNavActive(item.id);
                return (
                  <Tooltip
                    key={item.id}
                    content={item.label}
                    side="bottom"
                  >
                    <button
                      type="button"
                      onClick={() => setActiveNav(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={[
                        'group relative flex min-h-[42px] w-full items-center transition-colors cursor-pointer rounded-[var(--radius-control)]',
                        railCollapsed ? 'justify-center px-0' : 'justify-between px-3',
                        active
                          ? 'bg-[var(--surface-2)] text-[var(--ink)] font-medium border border-[var(--line-strong)]'
                          : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)]/70 hover:text-[var(--ink)] border border-transparent',
                      ].join(' ')}
                    >
                      {active && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-[var(--lime)]"
                        />
                      )}
                      <span className="flex min-w-0 items-center gap-2.5">
                        <Icon
                          className={[
                            'h-4 w-4 shrink-0',
                            active
                              ? 'text-[var(--lime)]'
                              : 'text-[var(--ink-2)] group-hover:text-[var(--ink)]',
                          ].join(' ')}
                          aria-hidden="true"
                        />
                        {!railCollapsed && (
                          <span className="truncate text-[14px]">{item.label}</span>
                        )}
                      </span>

                      {!railCollapsed && item.id === 'issues' && openIssuesCount > 0 && (
                        <span className="font-mono text-[12px] text-[var(--lime)] tabular-nums">
                          {openIssuesCount}
                        </span>
                      )}
                    </button>
                  </Tooltip>
                );
              })}
            </nav>
          </div>

          {/* Rail Privacy Card / Trigger */}
          <div className="px-2 pt-2">
            {railCollapsed ? (
              <Tooltip content="Private by default · Browser memory only" side="top">
                <button
                  type="button"
                  onClick={() => setPrivacyModalOpen(true)}
                  aria-label="Private by default details"
                  className="mx-auto flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] text-[var(--lime)] hover:border-[var(--line-strong)] cursor-pointer"
                >
                  <Lock className="h-4 w-4" aria-hidden="true" />
                </button>
              </Tooltip>
            ) : (
              <button
                type="button"
                onClick={() => setPrivacyModalOpen(true)}
                className="w-full rounded-[var(--radius-card-md)] border border-[var(--line)] bg-[var(--surface-2)] p-3 text-left transition-colors hover:border-[var(--line-strong)] cursor-pointer"
              >
                <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--ink)]">
                  <Lock className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" aria-hidden="true" />
                  <span>Private by default</span>
                </div>
                <p className="mt-1 text-[12px] leading-snug text-[var(--ink-2)] tabular-nums">
                  {datasetOrder.length} {datasetOrder.length === 1 ? 'file' : 'files'} in tab RAM
                </p>
              </button>
            )}
          </div>
        </motion.aside>

        {/* Right Column: Desktop Obsidian Header + Content Canvas */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {/* Desktop Top Header (>= 1024px) */}
          <header className="hidden lg:block rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--surface)] px-5 py-3 shadow-[var(--shadow-1)]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Left: Editable Workspace Name + Privacy pill */}
              <div className="flex min-w-0 items-center gap-2.5">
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
                    className="h-10 w-52 rounded-[12px] border border-[var(--lime)] bg-[var(--surface-2)] px-3 text-[15px] font-medium text-[var(--ink)] outline-none"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={startEditingName}
                    title="Click to rename workspace"
                    className="group inline-flex min-h-[40px] max-w-[260px] items-center gap-1.5 rounded-[12px] px-2.5 text-left text-[15px] font-medium text-[var(--ink)] hover:bg-[var(--surface-2)] cursor-pointer"
                  >
                    <span className="truncate">{workspaceName}</span>
                    <Pencil className="h-3.5 w-3.5 shrink-0 text-[var(--ink-3)] opacity-75 group-hover:opacity-100" />
                  </button>
                )}

                <Tooltip
                  content="All spreadsheets, column names, keys, and cells stay inside browser RAM. Local run counts exclude file contents."
                  side="bottom"
                >
                  <button
                    type="button"
                    onClick={() => setPrivacyModalOpen(true)}
                    className="inline-flex items-center gap-2 rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface-2)] px-3 py-1.5 text-[12px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full bg-[var(--lime)]"
                    />
                    In-memory only
                  </button>
                </Tooltip>
              </div>

              {/* Right Cluster: Search Cmd+K, Guided/Advanced, New operation CTA, Plan chip, Monogram */}
              <div className="flex items-center gap-2">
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

                <Button
                  variant="secondary"
                  size="sm"
                  shape="pill"
                  leadingIcon={<Search className="h-3.5 w-3.5 text-[var(--ink-3)]" />}
                  onClick={() => setCommandPaletteOpen(true)}
                >
                  <span>Search</span>
                  <span aria-hidden="true">
                    <Kbd className="ml-0.5">⌘K</Kbd>
                  </span>
                </Button>

                <button
                  type="button"
                  onClick={() => setActiveNav('billing')}
                  className="inline-flex min-h-[38px] items-center rounded-[var(--radius-pill)] border border-[var(--line)] bg-[var(--surface-2)] px-3 text-[12px] font-medium text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] cursor-pointer"
                >
                  {trialDaysLeft !== null
                    ? `Pro trial · ${trialDaysLeft}d left`
                    : `${activePlan.name} plan`}
                </button>

                <Button
                  variant="primary"
                  size="sm"
                  shape="pill"
                  trailingIcon={<Plus className="h-3.5 w-3.5" />}
                  chipArrow
                  onClick={() => setNewOpModalOpen(true)}
                >
                  New operation
                </Button>

                <button
                  type="button"
                  onClick={() => setClearModalOpen(true)}
                  disabled={datasetOrder.length === 0}
                  title="Clear workspace memory"
                  aria-label="Clear workspace memory"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-2)] text-[12px] font-semibold text-[var(--ink)] hover:border-[var(--line-strong)] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Secondary Row: Compact Pill Navigation Tabs + Live 5-Stage Progress */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-2.5">
              <nav aria-label="Quick workbench tabs" className="flex flex-wrap items-center gap-1">
                {PRIMARY_NAV_ITEMS.map((item) => {
                  const active = isNavActive(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveNav(item.id)}
                      className={[
                        'inline-flex min-h-[34px] items-center gap-1.5 rounded-[var(--radius-pill)] px-3 text-[13px] font-medium transition-colors cursor-pointer',
                        active
                          ? 'bg-[var(--ink)] text-[var(--on-ink)]'
                          : 'text-[var(--ink-2)] hover:bg-[var(--surface-2)] hover:text-[var(--ink)]',
                      ].join(' ')}
                    >
                      <span>{item.label}</span>
                      {item.id === 'issues' && openIssuesCount > 0 && (
                        <span className="font-mono text-[11px] tabular-nums opacity-80">
                          ({openIssuesCount})
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div
                aria-label="Pipeline progress"
                className="flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]"
              >
                {pipelineStages.map((stage, idx) => (
                  <span key={stage.label} className="inline-flex items-center gap-1.5">
                    <span
                      className={[
                        stage.done
                          ? 'text-[var(--lime)] font-medium'
                          : stage.current
                            ? 'text-[var(--ink)] font-medium'
                            : 'text-[var(--ink-3)]',
                      ].join(' ')}
                    >
                      {stage.label}
                    </span>
                    {idx < pipelineStages.length - 1 && (
                      <span aria-hidden="true" className="text-[var(--ink-3)]">
                        /
                      </span>
                    )}
                  </span>
                ))}
              </div>
            </div>
          </header>

          {/* Main Obsidian Content Surface */}
          <main
            id="workbench-content"
            className="flex-1 min-w-0 rounded-none lg:rounded-[var(--radius-card)] lg:border lg:border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] px-4 py-5 pb-28 sm:px-6 lg:pb-8 overflow-x-clip"
          >
            {trialDaysLeft !== null && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--lime)]/35 bg-[var(--lime-soft)] px-4 py-2.5 text-[13px] text-[var(--ink)]">
                <span>
                  <strong>14-day Pro trial:</strong> {trialDaysLeft}{' '}
                  {trialDaysLeft === 1 ? 'day' : 'days'} left · Audit packs, Unicode PDF, and 250k row checks unlocked.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNav('billing')}
                  className="font-medium text-[var(--lime)] underline underline-offset-4 cursor-pointer"
                >
                  Upgrade or view billing
                </button>
              </div>
            )}
            {entitlement.status === 'past_due' && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--cat-differs-on-dark)]/60 bg-[var(--surface-2)] px-4 py-2.5 text-[13px] text-[var(--ink)]">
                <span>
                  <strong>Payment past due:</strong> Update your billing details in Billing. Your local spreadsheets remain unlocked.
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNav('billing')}
                  className="font-medium text-[var(--lime)] underline underline-offset-4 cursor-pointer"
                >
                  Fix payment in Billing
                </button>
              </div>
            )}
            {sessionExpiredNotice && activeNav !== 'account' && activeNav !== 'billing' && (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--cat-only-a-on-dark)]/60 bg-[var(--surface-2)] px-4 py-2.5 text-[13px] text-[var(--ink)]">
                <span>
                  Session expired or signed out — local spreadsheets in tab RAM were preserved.
                </span>
                <Link
                  to="/sign-in?next=/app/account"
                  className="font-medium text-[var(--lime)] underline underline-offset-4"
                >
                  Sign back in
                </Link>
              </div>
            )}
            {children}
          </main>
        </div>
      </div>

      {/* MOBILE BOTTOM 5-SLOT BAR (< 1024px) — Keyboard-aware, single --lime center button */}
      {!isKeyboardOpen && (
        <nav
          aria-label="Mobile workbench navigation"
          className="lg:hidden fixed inset-x-0 bottom-0 z-[var(--z-nav)] border-t border-[var(--line)] bg-[var(--surface)]/95 backdrop-blur-xl px-2 pb-[max(8px,env(safe-area-inset-bottom))]"
        >
          <div className="mx-auto grid max-w-[520px] grid-cols-5 items-center gap-1 pt-1">
            {(
              [
                { id: 'home', label: 'Home', icon: Home },
                { id: 'import', label: 'Add', icon: FolderUp },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = isNavActive(tab.id);
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveNav(tab.id)}
                  className={[
                    'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[14px] text-[12px] font-medium cursor-pointer transition-colors',
                    active
                      ? 'text-[var(--ink)] bg-[var(--surface-2)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]',
                  ].join(' ')}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}

            {/* Center 52px --lime New Action Circle (only filled lime button on bar) */}
            <div className="flex items-center justify-center">
              <button
                type="button"
                aria-label="New operation"
                onClick={() => setNewOpModalOpen(true)}
                className="flex h-[52px] w-[52px] items-center justify-center rounded-full bg-[var(--lime)] text-[var(--lime-ink)] shadow-[var(--shadow-2)] active:scale-95 transition-transform cursor-pointer"
              >
                <Plus className="h-6 w-6" strokeWidth={2.25} aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setActiveNav('reconcile')}
              className={[
                'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[14px] text-[12px] font-medium cursor-pointer transition-colors',
                activeNav === 'reconcile'
                  ? 'text-[var(--ink)] bg-[var(--surface-2)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]',
              ].join(' ')}
            >
              <GitCompare className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Compare</span>
            </button>

            <button
              type="button"
              onClick={() => setMoreSheetOpen(true)}
              className={[
                'flex min-h-[52px] flex-col items-center justify-center gap-1 rounded-[14px] text-[12px] font-medium cursor-pointer transition-colors',
                moreSheetOpen
                  ? 'text-[var(--ink)] bg-[var(--surface-2)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]',
              ].join(' ')}
            >
              <MoreHorizontal className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>More</span>
            </button>
          </div>
        </nav>
      )}

      {/* NEW OPERATION ACTION PICKER MODAL / SHEET */}
      <Modal
        open={newOpModalOpen}
        onClose={() => setNewOpModalOpen(false)}
        title="Start an operation"
        description="Every step runs locally in this browser tab."
      >
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('import');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">Add files</p>
              <p className="text-[12px] text-[var(--ink-2)]">CSV, TSV, or XLSX</p>
            </div>
            <FolderUp className="h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              loadSampleData();
              setNewOpModalOpen(false);
              setActiveNav('explorer');
              toast('Sample files loaded', {
                description: 'Sample data. Nothing is uploaded.',
                tone: 'success',
              });
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">Use sample data</p>
              <p className="text-[12px] text-[var(--ink-2)]">Invoices & bank ledger pair</p>
            </div>
            <Sparkles className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('clean');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">Clean a table</p>
              <p className="text-[12px] text-[var(--ink-2)]">Trim, standardize, deduplicate</p>
            </div>
            <Eraser className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('reconcile');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">Compare two files</p>
              <p className="text-[12px] text-[var(--ink-2)]">Find matches and differences</p>
            </div>
            <GitCompare className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('combine');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Combine tables
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Join, append, or merge with conflict check
              </p>
            </div>
            <Merge className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('transform');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Transform table
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Filter, sort, summarize, lookup, formula
              </p>
            </div>
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('workflows');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Run a workflow or template
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Repeatable jobs & schema mapping
              </p>
            </div>
            <Workflow className="h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('validate');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Check rules & quality
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Format packs, rules & quality scorecard
              </p>
            </div>
            <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('issues');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Issues inbox
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Triage exceptions & preview fixes
              </p>
            </div>
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('reports');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Reports & audit pack
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Excel, PDF summary & .zip verification
              </p>
            </div>
            <FileCheck2 className="h-4 w-4 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => {
              setNewOpModalOpen(false);
              setActiveNav('projects');
            }}
            className="flex min-h-[56px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-4 py-3 text-left hover:border-[var(--line-strong)] cursor-pointer"
          >
            <div>
              <p className="text-[14px] font-medium text-[var(--ink)]">
                Save or open local project
              </p>
              <p className="text-[12px] text-[var(--ink-2)]">
                Autosave OFF · Optional AES-256 lock
              </p>
            </div>
            <HardDrive className="h-4 w-4 shrink-0 text-[var(--ink-2)]" aria-hidden="true" />
          </button>
        </div>
      </Modal>

      {/* PRIVACY EXPLAINER MODAL */}
      <Modal
        open={privacyModalOpen}
        onClose={() => setPrivacyModalOpen(false)}
        title="Private by default"
        description="Your spreadsheets never leave this device."
      >
        <div className="space-y-4 text-[14px] leading-relaxed text-[var(--ink-2)]">
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-4">
            <p className="font-medium text-[var(--ink)]">
              Zero server uploads
            </p>
            <p className="mt-1">
              Parsing, cleaning, combine, transform, workflows, comparison, and report exports all execute locally inside this browser.
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-4">
            <p className="font-medium text-[var(--ink)]">
              Autosave is off by default
            </p>
            <p className="mt-1">
              Nothing touches browser storage unless you explicitly save a workflow or save an encrypted project in Projects. Closing an unsaved tab clears RAM immediately.
            </p>
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="secondary"
              size="md"
              onClick={() => {
                setPrivacyModalOpen(false);
                setActiveNav('projects');
              }}
            >
              Open Projects
            </Button>
            <Button variant="primary" size="md" onClick={() => setPrivacyModalOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>

      {/* MOBILE WORKSPACE QUICK SHEET (from top bar workspace pill) */}
      <Sheet
        open={workspaceSheetOpen}
        onClose={() => setWorkspaceSheetOpen(false)}
        title="Workspace settings"
        description="Rename your active tab workspace or change guidance mode."
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="mobile-workspace-name" className="text-[13px] font-medium text-[var(--ink-2)]">
              Workspace name
            </label>
            <div className="flex gap-2">
              <input
                id="mobile-workspace-name"
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] px-3 text-[15px] text-[var(--ink)] outline-none focus:border-[var(--lime)]"
              />
              <Button
                variant="primary"
                size="md"
                onClick={() => {
                  setWorkspaceName(draftName);
                  setWorkspaceSheetOpen(false);
                }}
              >
                Save
              </Button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3">
            <span className="text-[14px] font-medium text-[var(--ink)]">Guidance</span>
            <Segmented
              ariaLabel="Workspace guidance"
              surface="dark"
              value={uiMode}
              onChange={(m) => setUiMode(m)}
              options={[
                { value: 'guided', label: 'Guided' },
                { value: 'advanced', label: 'Advanced' },
              ]}
            />
          </div>

          <div className="flex justify-between gap-2 pt-2 border-t border-[var(--line)]">
            <Button
              variant="quiet-danger"
              size="md"
              disabled={datasetOrder.length === 0}
              onClick={() => {
                setWorkspaceSheetOpen(false);
                setClearModalOpen(true);
              }}
            >
              Clear memory
            </Button>
            <Button variant="ghost" size="md" onClick={() => setWorkspaceSheetOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </Sheet>

      {/* MOBILE FULL-HEIGHT "MORE" SHEET */}
      <Sheet
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        fullScreen
        title="Workspace menu"
        description="In-memory only. Closing this tab clears your data."
      >
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3">
            <span className="text-[14px] font-medium text-[var(--ink)]">Mode</span>
            <Segmented
              ariaLabel="Mobile guidance mode"
              surface="dark"
              value={uiMode}
              onChange={(m) => setUiMode(m)}
              options={[
                { value: 'guided', label: 'Guided' },
                { value: 'advanced', label: 'Advanced' },
              ]}
            />
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ALL_RAIL_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.id);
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
                      ? 'border-[var(--lime)] bg-[var(--surface-2)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-2)]',
                  ].join(' ')}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={[
                        'h-4 w-4 shrink-0',
                        active ? 'text-[var(--lime)]' : 'text-[var(--ink-2)]',
                      ].join(' ')}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.id === 'issues' && openIssuesCount > 0 && (
                    <span className="font-mono text-[12px] text-[var(--lime)] tabular-nums">
                      {openIssuesCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="border-t border-[var(--line)] pt-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="quiet-danger"
                size="md"
                disabled={datasetOrder.length === 0}
                onClick={() => setClearModalOpen(true)}
              >
                Clear workspace
              </Button>
              <Button
                variant="secondary"
                size="md"
                leadingIcon={<MessageSquare className="h-4 w-4" />}
                onClick={() => {
                  setMoreSheetOpen(false);
                  setFeedbackOpen(true);
                }}
              >
                Send feedback
              </Button>
            </div>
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
