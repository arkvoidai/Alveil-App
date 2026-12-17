import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Modal, Button } from '../components/ui';
import { WorkspaceShell } from '../components/app/WorkspaceShell';
import { ImportView } from '../components/app/ImportView';
import { DataExplorerView } from '../components/app/DataExplorerView';
import { CleanWorkspaceView } from '../components/app/clean/CleanWorkspaceView';
import { RecipesView } from '../components/app/clean/RecipesView';
import {
  HelpView,
  SettingsView,
  SoonStageView,
  WorkspaceOverviewView,
} from '../components/app/StageViews';
import { useWorkbenchStore } from '../store/workbenchStore';

export default function WorkbenchPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const activeNav = useWorkbenchStore((s) => s.activeNav);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);
  const clearWorkspace = useWorkbenchStore((s) => s.clearWorkspace);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const prevPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      if (location.pathname === '/app/clean' && activeNav !== 'clean') {
        setActiveNav('clean');
        return;
      }
      if (location.pathname === '/app/recipes' && activeNav !== 'recipes') {
        setActiveNav('recipes');
        return;
      }
      return;
    }

    const desiredPath =
      activeNav === 'clean'
        ? '/app/clean'
        : activeNav === 'recipes'
          ? '/app/recipes'
          : '/app';

    if (location.pathname !== desiredPath) {
      prevPathRef.current = desiredPath;
      navigate(desiredPath, { replace: true });
    }
  }, [activeNav, location.pathname, navigate, setActiveNav]);

  const renderContent = () => {
    switch (activeNav) {
      case 'workspace':
        return <WorkspaceOverviewView />;
      case 'import':
        return <ImportView />;
      case 'explorer':
        return <DataExplorerView />;
      case 'clean':
        return <CleanWorkspaceView />;
      case 'recipes':
        return <RecipesView />;
      case 'reconcile':
      case 'merge':
      case 'validate':
      case 'results':
      case 'export':
        return <SoonStageView stage={activeNav} />;
      case 'settings':
        return (
          <SettingsView onRequestClearWorkspace={() => setConfirmClearOpen(true)} />
        );
      case 'help':
        return <HelpView />;
      default:
        return <ImportView />;
    }
  };

  return (
    <WorkspaceShell>
      {renderContent()}
      <Modal
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        title="Clear workspace?"
        description="This removes every imported dataset and profile from browser RAM. Source files on disk are unchanged."
      >
        <div className="flex justify-end gap-2.5 pt-2">
          <Button
            variant="ghost"
            size="md"
            onClick={() => setConfirmClearOpen(false)}
          >
            Cancel
          </Button>
          <Button
            variant="quiet-danger"
            size="md"
            onClick={() => {
              clearWorkspace();
              setConfirmClearOpen(false);
            }}
          >
            Clear memory
          </Button>
        </div>
      </Modal>
    </WorkspaceShell>
  );
}
