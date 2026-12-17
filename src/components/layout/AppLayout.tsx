import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  FileSpreadsheet,
  GitCompare,
  HelpCircle,
  Menu,
  ShieldCheck,
  SlidersHorizontal,
  Upload,
  UserCheck,
} from 'lucide-react';
import { SITE } from '../../config/site';
import { AlveilMark } from '../ui/AlveilMark';
import { Button } from '../ui/Button';
import { IconButton } from '../ui/IconButton';
import { Sheet } from '../ui/Sheet';
import { Tooltip } from '../ui/Tooltip';

export interface AppLayoutProps {
  children: ReactNode;
  activeSection?: 'overview' | 'import' | 'clean' | 'reconcile' | 'export';
}

const COMING_IN_LATER_RELEASE = 'Arrives in a later release';

interface NavStageItem {
  id: NonNullable<AppLayoutProps['activeSection']>;
  label: string;
  icon: ReactNode;
  disabled?: boolean;
}

const STAGES: NavStageItem[] = [
  {
    id: 'import',
    label: 'Add files & explore',
    icon: <Upload className="h-4 w-4" aria-hidden="true" />,
    disabled: true,
  },
  {
    id: 'clean',
    label: 'Clean & validate',
    icon: <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />,
    disabled: true,
  },
  {
    id: 'reconcile',
    label: 'Compare',
    icon: <GitCompare className="h-4 w-4" aria-hidden="true" />,
    disabled: true,
  },
  {
    id: 'export',
    label: 'Combine & export',
    icon: <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />,
    disabled: true,
  },
];

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <div className="flex h-full flex-col justify-between gap-6">
      <div>
        <div className="px-2">
          <p className="text-label-subtle">Workflow</p>
        </div>
        <nav aria-label="Workbench stages" className="mt-3 flex flex-col gap-1">
          {STAGES.map((stage) => (
            <Tooltip
              key={stage.id}
              content={COMING_IN_LATER_RELEASE}
              side="bottom"
              className="w-full"
            >
              <button
                type="button"
                disabled={stage.disabled}
                className="flex min-h-[44px] w-full items-center gap-3 rounded-[var(--radius-control)] px-3 text-left text-[14px] font-medium text-[var(--text-2)] opacity-55 cursor-not-allowed"
              >
                {stage.icon}
                <span className="truncate">{stage.label}</span>
              </button>
            </Tooltip>
          ))}
        </nav>

        <div className="mt-6 border-t border-[var(--line)] pt-5 px-2">
          <p className="text-label-subtle">Reference</p>
          <div className="mt-3 flex flex-col gap-1">
            <Link
              to="/formats"
              onClick={onNavigate}
              className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-control)] px-2 text-[14px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)] hover:text-[var(--ink)]"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              <span>Supported Formats</span>
            </Link>
            <Link
              to="/security"
              onClick={onNavigate}
              className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-control)] px-2 text-[14px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)] hover:text-[var(--ink)]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Local Privacy</span>
            </Link>
            <Link
              to="/help"
              onClick={onNavigate}
              className="flex min-h-[44px] items-center gap-2.5 rounded-[var(--radius-control)] px-2 text-[14px] font-medium text-[var(--text-2)] hover:bg-[var(--paper-2)] hover:text-[var(--ink)]"
            >
              <HelpCircle className="h-4 w-4" aria-hidden="true" />
              <span>Help</span>
            </Link>
          </div>
        </div>
      </div>

      <div className="rounded-[var(--radius-card)] border border-[var(--line)] bg-[var(--paper-2)] p-3.5">
        <p className="text-[14px] font-medium text-[var(--ink)]">
          Browser-only processing
        </p>
        <p className="mt-1 text-[14px] leading-snug text-[var(--text-2)]">
          Files stay in memory on this device. Works signed-out.
        </p>
        <Link
          to="/sign-in"
          onClick={onNavigate}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-[14px] font-medium text-[var(--ink)] underline underline-offset-4 hover:text-[var(--text-2)]"
        >
          <UserCheck className="h-4 w-4" aria-hidden="true" />
          <span>Sign in for recipe sync</span>
        </Link>
      </div>
    </div>
  );
}

export function AppLayout({ children }: AppLayoutProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="paper-canvas min-h-dvh flex flex-col text-[var(--ink)]">
      <a
        href="#workbench-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[var(--z-toast)] focus:rounded-[var(--radius-control)] focus:bg-[var(--ink)] focus:px-4 focus:py-2.5 focus:text-[14px] focus:font-medium focus:text-[var(--paper)]"
      >
        Skip to workbench
      </a>

      <header className="sticky top-0 z-[var(--z-nav)] border-b border-[var(--line)] bg-[var(--nav-bg)] backdrop-blur-[24px]">
        <div className="flex h-14 items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="lg:hidden">
              <IconButton
                aria-label="Open workbench menu"
                variant="ghost"
                size="md"
                onClick={() => setDrawerOpen(true)}
                icon={<Menu className="h-5 w-5" />}
              />
            </div>
            <Link
              to="/"
              className="inline-flex min-h-[44px] items-center gap-2 font-display text-[17px] font-semibold tracking-[-0.03em] text-[var(--ink)] whitespace-nowrap shrink-0"
            >
              <AlveilMark size={18} />
              <span>{SITE.name}</span>
            </Link>
            <span aria-hidden="true" className="text-[var(--line-strong)]">
              /
            </span>
            <span className="truncate text-[14px] font-medium text-[var(--text-2)]">
              Workbench
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Tooltip content={COMING_IN_LATER_RELEASE} side="bottom">
              <Button variant="secondary" size="sm" disabled>
                Add file
              </Button>
            </Tooltip>
            <Link to="/sign-in">
              <Button variant="ghost" size="sm">
                Sign in
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <div className="flex flex-1">
        <aside
          aria-label="Workbench sidebar"
          className="hidden lg:block w-[264px] shrink-0 border-r border-[var(--line)] bg-[var(--white)] p-4"
        >
          <SidebarContent />
        </aside>

        <Sheet
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          title="Workbench"
          fullScreen
        >
          <SidebarContent onNavigate={() => setDrawerOpen(false)} />
        </Sheet>

        <main
          id="workbench-main"
          className="min-w-0 flex-1 px-4 py-8 sm:px-8 lg:px-10"
        >
          <div className="mx-auto max-w-[1120px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
