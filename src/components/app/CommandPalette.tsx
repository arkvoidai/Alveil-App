import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Database,
  Eraser,
  FileCheck2,
  FileSpreadsheet,
  FolderOpen,
  GitCompare,
  HardDrive,
  HelpCircle,
  Layers,
  Merge,
  MessageSquare,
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
import { EASE_OUT, usePrefersReducedMotion } from '../../design/motion';
import { useAccountStore } from '../../store/accountStore';
import { useWorkbenchStore, type WorkbenchNavId } from '../../store/workbenchStore';
import { Kbd, toast } from '../ui';

interface CommandAction {
  id: string;
  label: string;
  category: 'Navigation' | 'Workspace' | 'File';
  keywords: string;
  shortcut?: string;
  icon: typeof Search;
  run: () => void;
}

function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  if (!q) {
    return 1;
  }
  const t = target.toLowerCase();
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    return 100 - exactIdx;
  }
  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      score += 5;
      qi += 1;
    }
  }
  return qi === q.length ? score : -1;
}

export interface CommandPaletteProps {
  onRequestClearWorkspace: () => void;
}

export function CommandPalette({ onRequestClearWorkspace }: CommandPaletteProps) {
  const open = useWorkbenchStore((s) => s.commandPaletteOpen);
  const setOpen = useWorkbenchStore((s) => s.setCommandPaletteOpen);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const uiMode = useWorkbenchStore((s) => s.uiMode);
  const setUiMode = useWorkbenchStore((s) => s.setUiMode);
  const loadSampleData = useWorkbenchStore((s) => s.loadSampleData);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const setActiveDatasetId = useWorkbenchStore((s) => s.setActiveDatasetId);

  const reducedMotion = usePrefersReducedMotion();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  // Global Cmd/Ctrl + K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(!open);
      } else if (e.key === 'Escape' && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setHighlightedIndex(0);
      const timer = window.setTimeout(() => {
        inputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const go = (nav: WorkbenchNavId) => () => {
      setActiveNav(nav);
      setOpen(false);
    };

    const navItems: CommandAction[] = [
      {
        id: 'nav-home',
        label: 'Go to Home',
        category: 'Navigation',
        keywords: 'home workspace overview summary status ledger',
        icon: Layers,
        run: go('home'),
      },
      {
        id: 'nav-import',
        label: 'Go to Add files',
        category: 'Navigation',
        keywords: 'import upload csv tsv xlsx drop file',
        icon: FolderOpen,
        run: go('import'),
      },
      {
        id: 'nav-explorer',
        label: 'Go to Explorer',
        category: 'Navigation',
        keywords: 'grid table inspect rows columns search profile',
        icon: Table2,
        run: go('explorer'),
      },
      {
        id: 'nav-clean',
        label: 'Go to Clean',
        category: 'Navigation',
        keywords: 'trim whitespace normalize dates currency clean',
        icon: Eraser,
        run: go('clean'),
      },
      {
        id: 'nav-reconcile',
        label: 'Go to Compare two files',
        category: 'Navigation',
        keywords: 'reconcile match keys diff compare',
        icon: GitCompare,
        run: go('reconcile'),
      },
      {
        id: 'nav-combine',
        label: 'Go to Combine tables',
        category: 'Navigation',
        keywords: 'merge join append combine tables conflict',
        icon: Merge,
        run: go('combine'),
      },
      {
        id: 'nav-transform',
        label: 'Go to Transform table',
        category: 'Navigation',
        keywords: 'filter sort aggregate summarize lookup compute formula',
        icon: SlidersHorizontal,
        run: go('transform'),
      },
      {
        id: 'nav-workflows',
        label: 'Go to Workflows & templates',
        category: 'Navigation',
        keywords: 'workflow automation template dag schedule drift',
        icon: Workflow,
        run: go('workflows'),
      },
      {
        id: 'nav-projects',
        label: 'Go to Local Projects',
        category: 'Navigation',
        keywords: 'save project encrypted alveil archive indexeddb',
        icon: HardDrive,
        run: go('projects'),
      },
      {
        id: 'nav-validate',
        label: 'Go to Check rules & quality scorecard',
        category: 'Navigation',
        keywords: 'validate check rules format pack scorecard drift',
        icon: ShieldCheck,
        run: go('validate'),
      },
      {
        id: 'nav-issues',
        label: 'Go to Issues inbox',
        category: 'Navigation',
        keywords: 'issues inbox review triage exceptions fix preview',
        icon: AlertCircle,
        run: go('issues'),
      },
      {
        id: 'nav-reports',
        label: 'Go to Report centre & audit packs',
        category: 'Navigation',
        keywords: 'reports pdf excel xlsx audit pack zip verify hash',
        icon: FileCheck2,
        run: go('reports'),
      },
      {
        id: 'nav-results',
        label: 'Go to Results',
        category: 'Navigation',
        keywords: 'discrepancies outcome audit results',
        icon: Database,
        run: go('results'),
      },
      {
        id: 'nav-export',
        label: 'Go to Export report',
        category: 'Navigation',
        keywords: 'download csv xlsx excel report manifest',
        icon: ArrowRight,
        run: go('export'),
      },
      {
        id: 'nav-recipes',
        label: 'Go to Saved steps',
        category: 'Navigation',
        keywords: 'recipes repeatable templates steps',
        icon: Sparkles,
        run: go('recipes'),
      },
      {
        id: 'nav-team',
        label: 'Go to Team & Shared Library',
        category: 'Navigation',
        keywords: 'team members invites shared workflows roles audit log',
        icon: Users,
        run: go('team'),
      },
      {
        id: 'nav-account',
        label: 'Go to Account & privacy',
        category: 'Navigation',
        keywords: 'account profile export delete sign out usage meter',
        icon: UserCheck,
        run: go('account'),
      },
      {
        id: 'nav-billing',
        label: 'Go to Plan & billing',
        category: 'Navigation',
        keywords: 'billing upgrade pro team trial invoice paddle portal',
        icon: Wallet,
        run: go('billing'),
      },
      {
        id: 'nav-settings',
        label: 'Go to Settings',
        category: 'Navigation',
        keywords: 'mode guided advanced privacy memory',
        icon: Settings,
        run: go('settings'),
      },
      {
        id: 'nav-help',
        label: 'Go to Help & shortcuts',
        category: 'Navigation',
        keywords: 'docs support shortcuts keyboard',
        icon: HelpCircle,
        run: go('help'),
      },
    ];

    const workspaceActions: CommandAction[] = [
      {
        id: 'act-feedback',
        label: 'Send in-app feedback',
        category: 'Workspace',
        keywords: 'feedback bug issue report suggestion',
        icon: MessageSquare,
        run: () => {
          setOpen(false);
          useAccountStore.getState().setFeedbackOpen(true);
        },
      },
      {
        id: 'act-sample',
        label: 'Load sample data (Invoices & Bank export)',
        category: 'Workspace',
        keywords: 'demo sample data 300 rows test',
        icon: Sparkles,
        run: () => {
          loadSampleData();
          setActiveNav('explorer');
          setOpen(false);
          toast('Sample data loaded into memory', {
            description: 'Sample data. Nothing is uploaded.',
            tone: 'success',
          });
        },
      },
      {
        id: 'act-mode',
        label:
          uiMode === 'guided'
            ? 'Switch to Advanced mode'
            : 'Switch to Guided mode',
        category: 'Workspace',
        keywords: 'mode toggle guided advanced options',
        icon: SlidersHorizontal,
        run: () => {
          const next = uiMode === 'guided' ? 'advanced' : 'guided';
          setUiMode(next);
          setOpen(false);
          toast(`Switched to ${next === 'guided' ? 'Guided' : 'Advanced'} mode`, {
            tone: 'info',
          });
        },
      },
      {
        id: 'act-clear',
        label: 'Clear workspace from memory',
        category: 'Workspace',
        keywords: 'reset delete remove files memory',
        icon: Trash2,
        run: () => {
          setOpen(false);
          onRequestClearWorkspace();
        },
      },
    ];

    const datasetActions: CommandAction[] = datasetOrder
      .map((id) => datasets[id])
      .filter((d): d is NonNullable<typeof d> => Boolean(d))
      .map((ds) => ({
        id: `ds-${ds.meta.id}`,
        label: `Open "${ds.meta.sourceFilename}"${ds.meta.sheetName ? ` · ${ds.meta.sheetName}` : ''}`,
        category: 'File' as const,
        keywords: `${ds.meta.sourceFilename} ${ds.meta.sheetName ?? ''} ${ds.meta.format}`,
        icon: FileSpreadsheet,
        run: () => {
          setActiveDatasetId(ds.meta.id);
          setActiveNav('explorer');
          setOpen(false);
        },
      }));

    return [...workspaceActions, ...datasetActions, ...navItems];
  }, [
    datasetOrder,
    datasets,
    loadSampleData,
    onRequestClearWorkspace,
    setActiveDatasetId,
    setActiveNav,
    setOpen,
    setUiMode,
    uiMode,
  ]);

  const filtered = useMemo(() => {
    if (!query.trim()) {
      return actions;
    }
    return actions
      .map((action) => ({
        action,
        score: fuzzyScore(
          query,
          `${action.label} ${action.category} ${action.keywords}`,
        ),
      }))
      .filter((item) => item.score >= 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.action);
  }, [actions, query]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((i) => (filtered.length > 0 ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((i) =>
        filtered.length > 0 ? (i - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filtered[highlightedIndex];
      if (chosen) {
        chosen.run();
      }
    }
  };

  if (typeof document === 'undefined') {
    return null;
  }

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[var(--z-modal)] flex items-start justify-center px-4 pt-[12dvh] sm:pt-[15dvh]">
          <motion.div
            aria-hidden="true"
            className="fixed inset-0 bg-[var(--scrim)] backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reducedMotion ? 0.08 : 0.16 }}
            onClick={() => setOpen(false)}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }
            }
            animate={
              reducedMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              reducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }
            }
            transition={{ duration: reducedMotion ? 0.1 : 0.18, ease: EASE_OUT }}
            className="relative z-10 w-full max-w-[560px] overflow-hidden rounded-[var(--radius-card-lg)] border border-[var(--line)] bg-[var(--white)] text-[var(--text)] shadow-[var(--shadow-3)]"
          >
            <div className="flex items-center gap-3 border-b border-[var(--line)] px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-[var(--ink-3)]" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleInputKeyDown}
                placeholder="Type a command, file, or screen..."
                aria-label="Search commands"
                className="min-h-[40px] flex-1 bg-transparent text-[15px] text-[var(--ink)] placeholder:text-[var(--ink-3)] outline-none"
              />
              <Kbd>Esc</Kbd>
            </div>

            <div className="max-h-[360px] overflow-y-auto p-2" role="listbox">
              {filtered.length === 0 ? (
                <div className="px-4 py-10 text-center text-[14px] text-[var(--ink-2)]">
                  No matching commands for “{query}”.
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === highlightedIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setHighlightedIndex(idx)}
                      onClick={() => item.run()}
                      className={[
                        'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[var(--radius-control)] px-3 py-2 text-left transition-colors cursor-pointer',
                        active
                          ? 'bg-[var(--lime-soft)] text-[var(--ink)]'
                          : 'text-[var(--ink)] hover:bg-[var(--paper-2)]',
                      ].join(' ')}
                    >
                      <span className="flex min-w-0 items-center gap-3">
                        <Icon
                          className={[
                            'h-4 w-4 shrink-0',
                            active ? 'text-[var(--lime-deep)]' : 'text-[var(--ink-2)]',
                          ].join(' ')}
                          aria-hidden="true"
                        />
                        <span className="truncate text-[14px] font-medium">
                          {item.label}
                        </span>
                      </span>
                      <span className="shrink-0 font-mono text-[12px] text-[var(--text-3)]">
                        {item.category}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[var(--line)] bg-[var(--paper-2)] px-4 py-2.5 text-[12px] text-[var(--text-2)]">
              <span className="flex items-center gap-2">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                <span>to navigate</span>
              </span>
              <span className="flex items-center gap-2">
                <Kbd>Enter</Kbd>
                <span>to run</span>
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
