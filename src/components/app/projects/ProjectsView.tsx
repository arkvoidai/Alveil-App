import { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Lock,
  Pencil,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  inspectAlveilArchiveManifest,
  PASSPHRASE_LOSS_WARNING,
  ProjectDecryptError,
  ProjectStorageQuotaError,
  type SavedProjectMeta,
} from '../../../persistence';
import { useAccountStore } from '../../../store/accountStore';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Switch,
  toast,
} from '../../ui';
import { SegmentedCapsuleMeter } from '../charts/SegmentedCapsuleMeter';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerFileDownload(filename: string, bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ProjectsView() {
  const workspaceName = useWorkbenchStore((s) => s.workspaceName);
  const datasetOrder = useWorkbenchStore((s) => s.datasetOrder);
  const datasets = useWorkbenchStore((s) => s.datasets);
  const savedRecipes = useWorkbenchStore((s) => s.savedRecipes);
  const savedWorkflows = useWorkbenchStore((s) => s.savedWorkflows);
  const savedProjects = useWorkbenchStore((s) => s.savedProjects);
  const activeProjectId = useWorkbenchStore((s) => s.activeProjectId);
  const storageUsage = useWorkbenchStore((s) => s.storageUsage);
  const activePlanId = useAccountStore((s) => s.entitlement.plan);

  const refreshSavedProjects = useWorkbenchStore((s) => s.refreshSavedProjects);
  const saveWorkspaceAsProject = useWorkbenchStore((s) => s.saveWorkspaceAsProject);
  const openSavedProject = useWorkbenchStore((s) => s.openSavedProject);
  const renameSavedProject = useWorkbenchStore((s) => s.renameSavedProject);
  const duplicateSavedProject = useWorkbenchStore((s) => s.duplicateSavedProject);
  const deleteSavedProject = useWorkbenchStore((s) => s.deleteSavedProject);
  const exportCurrentWorkspaceArchive = useWorkbenchStore(
    (s) => s.exportCurrentWorkspaceArchive,
  );
  const exportSavedProjectArchive = useWorkbenchStore(
    (s) => s.exportSavedProjectArchive,
  );
  const importProjectArchiveFile = useWorkbenchStore(
    (s) => s.importProjectArchiveFile,
  );
  const deleteAllLocalData = useWorkbenchStore((s) => s.deleteAllLocalData);

  const archiveImportRef = useRef<HTMLInputElement | null>(null);

  // Save Project / Export Archive Modal state
  const [saveModalMode, setSaveModalMode] = useState<'save-local' | 'export-archive' | null>(null);
  const [projectNameInput, setProjectNameInput] = useState(workspaceName);
  const [encryptEnabled, setEncryptEnabled] = useState(false);
  const [passphraseInput, setPassphraseInput] = useState('');
  const [passphraseConfirm, setPassphraseConfirm] = useState('');
  const [saving, setSaving] = useState(false);
  const [quotaErrorMessage, setQuotaErrorMessage] = useState<string | null>(null);

  // Unlock Modal State (for opening encrypted project or encrypted .alveil file)
  const [unlockTarget, setUnlockTarget] = useState<
    | { kind: 'project'; meta: SavedProjectMeta }
    | { kind: 'archive'; filename: string; bytes: Uint8Array; action: 'import' }
    | { kind: 'export-project'; meta: SavedProjectMeta }
    | null
  >(null);
  const [unlockPassphrase, setUnlockPassphrase] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);

  // Rename Modal
  const [renameTarget, setRenameTarget] = useState<SavedProjectMeta | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  // Delete All Data Confirmation
  const [deleteAllModalOpen, setDeleteAllModalOpen] = useState(false);

  useEffect(() => {
    void refreshSavedProjects();
  }, [refreshSavedProjects]);

  const totalActiveRows = datasetOrder.reduce(
    (sum, id) => sum + (datasets[id]?.rowCount ?? 0),
    0,
  );

  const openSaveDialog = (mode: 'save-local' | 'export-archive') => {
    setProjectNameInput(workspaceName);
    setEncryptEnabled(false);
    setPassphraseInput('');
    setPassphraseConfirm('');
    setQuotaErrorMessage(null);
    setSaveModalMode(mode);
  };

  const handleConfirmSaveOrExport = async () => {
    if (!projectNameInput.trim()) {
      toast('Enter a project name', { tone: 'error' });
      return;
    }
    if (encryptEnabled) {
      if (passphraseInput.length < 4) {
        toast('Use a passphrase of at least 4 characters', { tone: 'error' });
        return;
      }
      if (passphraseInput !== passphraseConfirm) {
        toast('Passphrases do not match', { tone: 'error' });
        return;
      }
    }

    setSaving(true);
    setQuotaErrorMessage(null);
    try {
      const passphrase = encryptEnabled ? passphraseInput : undefined;
      if (saveModalMode === 'save-local') {
        const meta = await saveWorkspaceAsProject({
          name: projectNameInput.trim(),
          passphrase,
        });
        setSaveModalMode(null);
        toast('Project saved in this browser', {
          description: `${meta.name} (${formatBytes(meta.storedByteSize)}${meta.encrypted ? ', AES-256 encrypted' : ''}).`,
          tone: 'success',
        });
      } else if (saveModalMode === 'export-archive') {
        const res = await exportCurrentWorkspaceArchive({
          projectName: projectNameInput.trim(),
          passphrase,
        });
        triggerFileDownload(res.filename, res.bytes);
        setSaveModalMode(null);
        toast('Exported portable .alveil archive', {
          description: `${res.filename} (${formatBytes(res.bytes.byteLength)})`,
          tone: 'success',
        });
      }
    } catch (err) {
      if (err instanceof ProjectStorageQuotaError) {
        setQuotaErrorMessage(`${err.whatHappened} ${err.nextStep}`);
      } else if (err instanceof Error && err.message.includes('Free plan limit reached')) {
        setSaveModalMode(null);
      } else {
        toast('Could not save project', {
          description: err instanceof Error ? err.message : 'Unexpected storage error.',
          tone: 'error',
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleOpenProject = async (meta: SavedProjectMeta) => {
    if (meta.encrypted) {
      setUnlockPassphrase('');
      setUnlockError(null);
      setUnlockTarget({ kind: 'project', meta });
      return;
    }
    try {
      await openSavedProject(meta.id);
      toast('Project restored to tab RAM', {
        description: `${meta.name} (${meta.datasetCount} tables).`,
        tone: 'success',
      });
    } catch (err) {
      toast('Could not open project', {
        description: err instanceof Error ? err.message : 'Project payload is corrupted.',
        tone: 'error',
      });
    }
  };

  const handleExportProject = async (meta: SavedProjectMeta) => {
    if (meta.encrypted) {
      setUnlockPassphrase('');
      setUnlockError(null);
      setUnlockTarget({ kind: 'export-project', meta });
      return;
    }
    try {
      const res = await exportSavedProjectArchive({ projectId: meta.id });
      triggerFileDownload(res.filename, res.bytes);
      toast('Exported .alveil archive', { description: res.filename, tone: 'success' });
    } catch (err) {
      toast('Archive export failed', {
        description: err instanceof Error ? err.message : 'Unknown error.',
        tone: 'error',
      });
    }
  };

  const handleSelectArchiveFile = async (file: File) => {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const manifest = inspectAlveilArchiveManifest(bytes);
      if (manifest.encrypted) {
        setUnlockPassphrase('');
        setUnlockError(null);
        setUnlockTarget({
          kind: 'archive',
          filename: file.name,
          bytes,
          action: 'import',
        });
        return;
      }
      const res = await importProjectArchiveFile(bytes);
      toast('Archive opened cleanly', {
        description: `Imported "${res.projectName}" (${res.datasetCount} tables).`,
        tone: 'success',
      });
    } catch (err) {
      toast('Invalid .alveil archive', {
        description: err instanceof Error ? err.message : 'Could not inspect archive.',
        tone: 'error',
      });
    }
  };

  const handleConfirmUnlock = async () => {
    if (!unlockTarget) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      if (unlockTarget.kind === 'project') {
        const meta = await openSavedProject(unlockTarget.meta.id, unlockPassphrase);
        setUnlockTarget(null);
        toast('Encrypted project unlocked', {
          description: `${meta.name} loaded into tab RAM.`,
          tone: 'success',
        });
      } else if (unlockTarget.kind === 'export-project') {
        const res = await exportSavedProjectArchive({
          projectId: unlockTarget.meta.id,
          passphrase: unlockPassphrase,
        });
        triggerFileDownload(res.filename, res.bytes);
        setUnlockTarget(null);
        toast('Encrypted .alveil archive exported', { tone: 'success' });
      } else {
        const res = await importProjectArchiveFile(
          unlockTarget.bytes,
          unlockPassphrase,
        );
        setUnlockTarget(null);
        toast('Encrypted .alveil archive unlocked', {
          description: `Opened "${res.projectName}" (${res.datasetCount} tables).`,
          tone: 'success',
        });
      }
    } catch (err) {
      if (err instanceof ProjectDecryptError) {
        setUnlockError(err.message);
      } else {
        setUnlockError(err instanceof Error ? err.message : 'Failed to unlock payload.');
      }
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-label-subtle">Local encrypted projects</p>
            <Badge tone="neutral" showIcon={false}>
              Autosave OFF
            </Badge>
          </div>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Save & restore workspaces privately
          </h1>
          <p className="mt-1.5 max-w-[62ch] text-[15px] text-[var(--ink-2)]">
            Autosave is off by default so spreadsheets leave browser RAM only when you explicitly click Save or export an encrypted .alveil archive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={archiveImportRef}
            type="file"
            accept=".alveil,application/zip"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleSelectArchiveFile(file);
              e.target.value = '';
            }}
          />
          <Button
            variant="secondary"
            size="sm"
            shape="pill"
            leadingIcon={<Upload className="h-3.5 w-3.5" />}
            onClick={() => archiveImportRef.current?.click()}
          >
            Open .alveil file
          </Button>
          <Button
            variant="secondary"
            size="sm"
            shape="pill"
            leadingIcon={<Archive className="h-3.5 w-3.5" />}
            onClick={() => openSaveDialog('export-archive')}
          >
            Export .alveil
          </Button>
          <Button
            variant="primary"
            size="sm"
            shape="pill"
            leadingIcon={<Save className="h-3.5 w-3.5" />}
            onClick={() => openSaveDialog('save-local')}
          >
            Save current project
          </Button>
        </div>
      </div>

      {/* Storage Usage Capsule Meter */}
      <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
        <SegmentedCapsuleMeter
          currentPlanId={activePlanId}
          activeRows={totalActiveRows}
          activeFiles={datasetOrder.length}
          savedRecipesCount={savedRecipes.length}
          savedWorkflowsCount={savedWorkflows.length}
          savedProjectsCount={savedProjects.length}
        />

        <div className="grid gap-3 border-t border-[var(--line)] pt-4 sm:grid-cols-3 text-[13px]">
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
              Local IndexedDB usage
            </p>
            <p className="mt-1 font-display text-[20px] font-medium text-[var(--ink)] tabular-nums">
              {formatBytes(storageUsage?.usedBytes ?? 0)}
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
              Gzip savings
            </p>
            <p className="mt-1 font-display text-[20px] font-medium text-[var(--lime)] tabular-nums">
              {formatBytes(storageUsage?.compressedBytesSaved ?? 0)} saved
            </p>
          </div>
          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5">
            <p className="text-[11px] uppercase tracking-wider text-[var(--ink-3)]">
              Browser storage quota
            </p>
            <p className="mt-1 font-display text-[20px] font-medium text-[var(--ink)] tabular-nums">
              {storageUsage?.quotaBytes ? formatBytes(storageUsage.quotaBytes) : 'Available'}
            </p>
          </div>
        </div>
      </Card>

      {/* Saved Projects List */}
      {savedProjects.length === 0 ? (
        <EmptyState
          title="No projects saved on this device"
          description="Your active files stay strictly in RAM until you click Save current project or export an .alveil archive."
          action={
            <Button
              variant="primary"
              size="md"
              leadingIcon={<Save className="h-4 w-4" />}
              onClick={() => openSaveDialog('save-local')}
            >
              Save workspace locally
            </Button>
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {savedProjects.map((proj) => {
            const isActive = proj.id === activeProjectId;
            return (
              <Card
                key={proj.id}
                radius="lg"
                surface="subtle"
                padding="lg"
                className={[
                  'flex flex-col justify-between gap-4',
                  isActive ? 'border-[var(--lime)]/45' : '',
                ].join(' ')}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <HardDrive className="h-4 w-4 shrink-0 text-[var(--ink-2)]" />
                        <h2 className="truncate font-display text-[18px] font-medium text-[var(--ink)]">
                          {proj.name}
                        </h2>
                        {isActive && (
                          <Badge tone="accent" showIcon={false}>
                            Active
                          </Badge>
                        )}
                      </div>
                      <p className="mt-1 text-[12px] text-[var(--ink-3)] tabular-nums">
                        Updated {new Date(proj.updatedAt).toLocaleString()}
                      </p>
                    </div>
                    {proj.encrypted && (
                      <Badge tone="neutral" showIcon={false}>
                        <Lock className="mr-1 h-3 w-3 text-[var(--lime)]" />
                        AES-256
                      </Badge>
                    )}
                  </div>

                  <p className="text-[13px] text-[var(--ink-2)] tabular-nums">
                    {proj.datasetCount} {proj.datasetCount === 1 ? 'table' : 'tables'} ·{' '}
                    {proj.totalRows.toLocaleString()} rows · {formatBytes(proj.storedByteSize)} stored
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <Button
                    variant="primary"
                    size="sm"
                    shape="pill"
                    leadingIcon={<FolderOpen className="h-3.5 w-3.5" />}
                    onClick={() => void handleOpenProject(proj)}
                  >
                    Open
                  </Button>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Rename ${proj.name}`}
                      onClick={() => {
                        setRenameTarget(proj);
                        setRenameDraft(proj.name);
                      }}
                    >
                      <Pencil className="h-4 w-4 text-[var(--ink-2)]" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Duplicate ${proj.name}`}
                      onClick={() => void duplicateSavedProject(proj.id)}
                    >
                      <Copy className="h-4 w-4 text-[var(--ink-2)]" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Export ${proj.name} archive`}
                      onClick={() => void handleExportProject(proj)}
                    >
                      <Download className="h-4 w-4 text-[var(--ink-2)]" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${proj.name}`}
                      onClick={() => void deleteSavedProject(proj.id)}
                    >
                      <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Wipe All Local Data Danger Card */}
      <Card radius="md" surface="subtle" padding="md">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[14px] font-medium text-[var(--ink)]">
              Remove every saved project, workflow, and activity log from this browser
            </p>
            <p className="mt-0.5 text-[13px] text-[var(--ink-2)]">
              Immediately wipes IndexedDB object stores and local settings. Exported .alveil files on your disk are unaffected.
            </p>
          </div>
          <Button
            variant="quiet-danger"
            size="sm"
            leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
            onClick={() => setDeleteAllModalOpen(true)}
          >
            Delete all local data
          </Button>
        </div>
      </Card>

      {/* Save / Export Modal */}
      <Modal
        open={saveModalMode !== null}
        onClose={() => !saving && setSaveModalMode(null)}
        title={
          saveModalMode === 'export-archive'
            ? 'Export .alveil project archive'
            : 'Save project to browser storage'
        }
        description="Includes loaded tables, immutable Ledger versions, workflows, and guidance settings."
      >
        <div className="space-y-4">
          <Input
            label="Project name"
            value={projectNameInput}
            onChange={(e) => setProjectNameInput(e.target.value)}
            placeholder="Monthly Close Workspace"
          />

          <div className="rounded-[var(--radius-control)] border border-[var(--line)] bg-[var(--surface-2)] p-3.5 text-[12px] text-[var(--ink-2)]">
            <p className="font-medium text-[var(--ink)]">What will be saved:</p>
            <ul className="mt-1 space-y-0.5 list-disc list-inside tabular-nums">
              <li>{datasetOrder.length} loaded tables ({totalActiveRows.toLocaleString()} rows)</li>
              <li>Full immutable SHA-256 operation ledger & row lineage</li>
              <li>{savedWorkflows.length} saved workflows + UI preferences</li>
              <li>Gzip compressed locally inside {saveModalMode === 'export-archive' ? 'a portable .alveil ZIP file' : 'this browser IndexedDB database'}</li>
            </ul>
          </div>

          <Switch
            surface="dark"
            checked={encryptEnabled}
            onCheckedChange={setEncryptEnabled}
            label="Protect with AES-256-GCM passphrase"
          />

          {encryptEnabled && (
            <div className="space-y-3 rounded-[var(--radius-control)] border border-[var(--line-strong)] bg-[var(--surface-2)] p-3.5">
              <div className="flex items-start gap-2 rounded-[10px] border border-[var(--cat-differs-ink)]/40 bg-[var(--cat-differs-bg)] p-2.5 text-[12px] text-[var(--cat-differs-ink)]">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{PASSPHRASE_LOSS_WARNING}</span>
              </div>
              <Input
                label="Passphrase (PBKDF2 650k iterations)"
                type="password"
                value={passphraseInput}
                onChange={(e) => setPassphraseInput(e.target.value)}
                placeholder="Enter strong passphrase"
              />
              <Input
                label="Confirm passphrase"
                type="password"
                value={passphraseConfirm}
                onChange={(e) => setPassphraseConfirm(e.target.value)}
                placeholder="Repeat passphrase"
              />
            </div>
          )}

          {quotaErrorMessage && (
            <div className="rounded-[var(--radius-control)] border border-[var(--cat-only-a-ink)]/45 bg-[var(--cat-only-a-bg)] p-3 text-[13px] text-[var(--cat-only-a-ink)]">
              {quotaErrorMessage}
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              variant="ghost"
              size="md"
              disabled={saving}
              onClick={() => setSaveModalMode(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={saving}
              onClick={() => void handleConfirmSaveOrExport()}
            >
              {saving
                ? 'Encrypting & writing…'
                : saveModalMode === 'export-archive'
                  ? 'Download .alveil'
                  : 'Save project'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Passphrase Unlock Modal */}
      <Modal
        open={unlockTarget !== null}
        onClose={() => !unlocking && setUnlockTarget(null)}
        title="Enter passphrase to unlock"
        description={
          unlockTarget?.kind === 'archive'
            ? `Unlocking "${unlockTarget.filename}" locally via WebCrypto PBKDF2 + AES-GCM.`
            : `Unlocking "${unlockTarget?.meta.name ?? 'project'}" locally.`
        }
      >
        <div className="space-y-4">
          <Input
            label="Passphrase"
            type="password"
            value={unlockPassphrase}
            onChange={(e) => setUnlockPassphrase(e.target.value)}
            placeholder="Enter passphrase"
          />
          {unlockError && (
            <p className="text-[13px] text-[var(--cat-only-a-ink)]">{unlockError}</p>
          )}
          <div className="flex justify-end gap-2.5">
            <Button
              variant="ghost"
              size="md"
              disabled={unlocking}
              onClick={() => setUnlockTarget(null)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              disabled={unlocking || unlockPassphrase.length === 0}
              onClick={() => void handleConfirmUnlock()}
            >
              {unlocking ? 'Decrypting…' : 'Unlock'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Rename Modal */}
      <Modal
        open={renameTarget !== null}
        onClose={() => setRenameTarget(null)}
        title="Rename saved project"
      >
        <div className="space-y-4">
          <Input
            label="Project name"
            value={renameDraft}
            onChange={(e) => setRenameDraft(e.target.value)}
          />
          <div className="flex justify-end gap-2.5">
            <Button variant="ghost" size="md" onClick={() => setRenameTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                if (renameTarget && renameDraft.trim()) {
                  void renameSavedProject(renameTarget.id, renameDraft.trim());
                  setRenameTarget(null);
                  toast('Project renamed', { tone: 'success' });
                }
              }}
            >
              Save name
            </Button>
          </div>
        </div>
      </Modal>

      {/* Delete All Local Data Confirmation */}
      <Modal
        open={deleteAllModalOpen}
        onClose={() => setDeleteAllModalOpen(false)}
        title="Delete all local data?"
        description="This permanently erases every saved local project, saved workflow, cleaning recipe, and activity counter from this browser."
      >
        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="ghost" size="md" onClick={() => setDeleteAllModalOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="quiet-danger"
            size="md"
            leadingIcon={<Trash2 className="h-4 w-4" />}
            onClick={() => {
              void deleteAllLocalData().then(() => {
                setDeleteAllModalOpen(false);
                toast('All local data erased', { tone: 'info' });
              });
            }}
          >
            Delete all local data
          </Button>
        </div>
      </Modal>
    </div>
  );
}
