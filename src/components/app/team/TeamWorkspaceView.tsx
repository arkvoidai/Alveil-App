import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  Copy,
  History,
  Lock,
  Play,
  Plus,
  RotateCcw,
  Share2,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { assertRecipeConfigOnly } from '../../../core/model/RecipePayloadGuard';
import { serializeWorkflowJson, type WorkflowDefinition } from '../../../core/workflows/types';
import {
  getSupabaseClient,
  type AuditLogRow,
  type OrganisationRow,
  type OrgMemberRow,
  type OrgRole,
  type SharedWorkflowRow,
} from '../../../lib/supabase';
import { useAccountStore } from '../../../store/accountStore';
import { useWorkbenchStore } from '../../../store/workbenchStore';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  Segmented,
  Select,
  toast,
} from '../../ui';

type TeamTab = 'library' | 'members' | 'activity';

interface WorkflowVersionEntry {
  version: number;
  updatedAt: string;
  updatedBy?: string;
  workflow: WorkflowDefinition;
}

export function TeamWorkspaceView() {
  const location = useLocation();
  const navigate = useNavigate();

  const user = useAccountStore((s) => s.user);
  const session = useAccountStore((s) => s.session);
  const can = useAccountStore((s) => s.can);
  const requireFeature = useAccountStore((s) => s.requireFeature);

  const savedWorkflows = useWorkbenchStore((s) => s.savedWorkflows);
  const saveWorkflowDefinition = useWorkbenchStore((s) => s.saveWorkflowDefinition);
  const setSelectedWorkflowId = useWorkbenchStore((s) => s.setSelectedWorkflowId);
  const setActiveNav = useWorkbenchStore((s) => s.setActiveNav);

  const [tab, setTab] = useState<TeamTab>('library');
  const [loading, setLoading] = useState(false);
  const [orgs, setOrgs] = useState<OrganisationRow[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');
  const [members, setMembers] = useState<OrgMemberRow[]>([]);
  const [sharedWorkflows, setSharedWorkflows] = useState<SharedWorkflowRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);

  const [newOrgName, setNewOrgName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [manualInviteToken, setManualInviteToken] = useState('');

  const [publishWfId, setPublishWfId] = useState('');
  const [historyWorkflow, setHistoryWorkflow] = useState<SharedWorkflowRow | null>(null);
  const [busy, setBusy] = useState(false);

  const activeOrg = orgs.find((o) => o.id === selectedOrgId) ?? orgs[0] ?? null;
  const myMember = members.find((m) => m.user_id === user?.id) ?? null;
  const isOwnerOrAdmin = myMember?.role === 'owner' || myMember?.role === 'admin';
  const canWriteLibrary =
    myMember?.role === 'owner' || myMember?.role === 'admin' || myMember?.role === 'member';

  const loadOrgs = useCallback(async () => {
    const client = getSupabaseClient();
    if (!client || !user) return;
    setLoading(true);
    try {
      const { data } = await client
        .from('organisations')
        .select('*')
        .order('created_at', { ascending: false });
      const list = (data ?? []) as unknown as OrganisationRow[];
      setOrgs(list);
      if (list.length > 0 && !selectedOrgId) {
        setSelectedOrgId(list[0]!.id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedOrgId, user]);

  const loadOrgDetails = useCallback(async (orgId: string) => {
    const client = getSupabaseClient();
    if (!client || !orgId) return;
    const [memRes, wfRes, logRes] = await Promise.all([
      client
        .from('org_members')
        .select('*')
        .eq('org_id', orgId),
      client
        .from('shared_workflows')
        .select('*')
        .eq('org_id', orgId)
        .order('updated_at', { ascending: false }),
      client
        .from('audit_log')
        .select('*')
        .eq('org_id', orgId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);
    setMembers((memRes.data ?? []) as unknown as OrgMemberRow[]);
    setSharedWorkflows((wfRes.data ?? []) as unknown as SharedWorkflowRow[]);
    setAuditLogs((logRes.data ?? []) as unknown as AuditLogRow[]);
  }, []);

  useEffect(() => {
    void loadOrgs();
  }, [loadOrgs]);

  useEffect(() => {
    if (activeOrg?.id) {
      void loadOrgDetails(activeOrg.id);
    }
  }, [activeOrg?.id, loadOrgDetails]);

  const handleAcceptInviteToken = useCallback(
    async (rawToken: string) => {
      if (!session?.access_token) {
        toast('Sign in first to accept a team invitation', { tone: 'info' });
        return;
      }
      setBusy(true);
      try {
        const res = await fetch('/api/team/accept', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'ALVEIL-Client',
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({ token: rawToken.trim() }),
        });
        const json = (await res.json()) as { orgId?: string; role?: string; error?: string };
        if (!res.ok || !json.orgId) {
          throw new Error(json.error ?? 'Could not accept invitation.');
        }
        setManualInviteToken('');
        await loadOrgs();
        setSelectedOrgId(json.orgId);
        toast('Joined team workspace', {
          description: `Role assigned: ${json.role ?? 'member'}`,
          tone: 'success',
        });
        navigate('/app/team', { replace: true });
      } catch (err) {
        toast('Invitation rejected', {
          description: err instanceof Error ? err.message : 'Invalid or expired invite.',
          tone: 'error',
        });
      } finally {
        setBusy(false);
      }
    },
    [loadOrgs, navigate, session?.access_token],
  );

  // Auto-handle ?invite=<token>
  useEffect(() => {
    const token = new URLSearchParams(location.search).get('invite');
    if (token && session?.access_token) {
      void handleAcceptInviteToken(token);
    }
  }, [handleAcceptInviteToken, location.search, session?.access_token]);

  const handleCreateOrg = async () => {
    if (
      !requireFeature({
        feature: 'sharedLibrary',
        blockedAction: 'Create a Team workspace',
        reason:
          'Shared Workflow Library, multi-user seats (Owner, Admin, Member, Viewer), and team audit logs require the Team plan.',
        requiredPlan: 'team',
      })
    ) {
      return;
    }
    const client = getSupabaseClient();
    if (!client || !user) return;
    if (newOrgName.trim().length < 2) {
      toast('Enter an organisation name (min 2 characters)', { tone: 'error' });
      return;
    }
    setBusy(true);
    try {
      const { data: orgId, error } = await client.rpc('create_organisation_with_owner', {
        p_name: newOrgName.trim(),
        p_seat_limit: 3,
      });
      if (error || !orgId) {
        throw new Error(error?.message ?? 'Could not create organisation.');
      }
      setNewOrgName('');
      await loadOrgs();
      setSelectedOrgId(String(orgId));
      toast('Team workspace created', { tone: 'success' });
    } catch (err) {
      toast('Creation failed', {
        description: err instanceof Error ? err.message : 'Check Team plan entitlement.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSendInvite = async () => {
    if (!activeOrg || !session?.access_token) return;
    if (
      !requireFeature({
        feature: 'sharedLibrary',
        blockedAction: 'Invite team members',
        reason: 'Team invitations synced with billing seats require the Team plan.',
        requiredPlan: 'team',
      })
    ) {
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/team/invite', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'ALVEIL-Client',
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          orgId: activeOrg.id,
          email: inviteEmail.trim(),
          role: inviteRole,
        }),
      });
      const json = (await res.json()) as { inviteUrl?: string; error?: string };
      if (!res.ok || !json.inviteUrl) {
        throw new Error(json.error ?? 'Failed to create invite.');
      }
      setInviteEmail('');
      setLatestInviteUrl(json.inviteUrl);
      await loadOrgDetails(activeOrg.id);
      toast('Single-use invite generated', {
        description: 'Copy the secure invite link below. Token expires in 7 days.',
        tone: 'success',
      });
    } catch (err) {
      toast('Invite failed', {
        description: err instanceof Error ? err.message : 'Could not send invite.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateRole = async (memberUserId: string, nextRole: OrgRole) => {
    const client = getSupabaseClient();
    if (!client || !activeOrg) return;
    const { error } = await client
      .from('org_members')
      .update({ role: nextRole })
      .eq('org_id', activeOrg.id)
      .eq('user_id', memberUserId);
    if (error) {
      toast('Could not update role', { description: error.message, tone: 'error' });
      return;
    }
    await client.from('audit_log').insert({
      org_id: activeOrg.id,
      actor_id: user?.id ?? null,
      action: 'member.role_updated',
      target_type: 'org_member',
      target_id: memberUserId,
      metadata: { role: nextRole },
    });
    await loadOrgDetails(activeOrg.id);
    toast('Member role updated', { tone: 'success' });
  };

  const handleRemoveMember = async (memberUserId: string) => {
    const client = getSupabaseClient();
    if (!client || !activeOrg) return;
    const { error } = await client
      .from('org_members')
      .delete()
      .eq('org_id', activeOrg.id)
      .eq('user_id', memberUserId);
    if (error) {
      toast('Could not remove member', { description: error.message, tone: 'error' });
      return;
    }
    await client.from('audit_log').insert({
      org_id: activeOrg.id,
      actor_id: user?.id ?? null,
      action: 'member.removed',
      target_type: 'org_member',
      target_id: memberUserId,
      metadata: {},
    });
    await loadOrgDetails(activeOrg.id);
    toast('Member removed', { tone: 'info' });
  };

  const handlePublishWorkflow = async () => {
    if (
      !requireFeature({
        feature: 'sharedLibrary',
        blockedAction: 'Publish workflow to Shared Library',
        reason: 'Shared Team workflow library requires an active Team plan seat.',
        requiredPlan: 'team',
      })
    ) {
      return;
    }
    const client = getSupabaseClient();
    if (!client || !activeOrg || !user) return;
    const wf = savedWorkflows.find((w) => w.id === (publishWfId || savedWorkflows[0]?.id));
    if (!wf) {
      toast('Save a local workflow first before publishing', { tone: 'info' });
      return;
    }

    const parsedConfig = JSON.parse(serializeWorkflowJson(wf)) as Record<string, unknown>;
    assertRecipeConfigOnly(parsedConfig);

    setBusy(true);
    try {
      const versionEntry: WorkflowVersionEntry = {
        version: 1,
        updatedAt: new Date().toISOString(),
        updatedBy: user.id,
        workflow: wf,
      };
      const { error } = await client.from('shared_workflows').insert({
        org_id: activeOrg.id,
        name: wf.name,
        description: wf.description ?? '',
        current_version: 1,
        workflow_json: parsedConfig,
        workflow_versions: [versionEntry],
        created_by: user.id,
        updated_by: user.id,
      });
      if (error) {
        throw new Error(error.message);
      }
      await client.from('audit_log').insert({
        org_id: activeOrg.id,
        actor_id: user.id,
        action: 'workflow.published',
        target_type: 'shared_workflow',
        target_id: wf.id,
        metadata: { name: wf.name, stepCount: wf.steps.length },
      });
      await loadOrgDetails(activeOrg.id);
      toast('Workflow published to Shared Library', {
        description: 'Config JSON synced. Zero spreadsheet rows uploaded.',
        tone: 'success',
      });
    } catch (err) {
      toast('Publish blocked', {
        description: err instanceof Error ? err.message : 'Config schema validation failed.',
        tone: 'error',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreVersion = async (row: SharedWorkflowRow, entry: WorkflowVersionEntry) => {
    const client = getSupabaseClient();
    if (!client || !activeOrg || !user) return;
    const nextVersion = (row.current_version ?? row.version ?? 1) + 1;
    const nextHistory: WorkflowVersionEntry[] = [
      ...(Array.isArray(row.workflow_versions) ? (row.workflow_versions as WorkflowVersionEntry[]) : []),
      {
        version: nextVersion,
        updatedAt: new Date().toISOString(),
        updatedBy: user.id,
        workflow: entry.workflow,
      },
    ];
    const parsedConfig = JSON.parse(serializeWorkflowJson(entry.workflow)) as Record<string, unknown>;
    assertRecipeConfigOnly(parsedConfig);

    const { error } = await client
      .from('shared_workflows')
      .update({
        current_version: nextVersion,
        workflow_json: parsedConfig,
        workflow_versions: nextHistory,
        updated_by: user.id,
      })
      .eq('id', row.id);

    if (error) {
      toast('Restore failed', { description: error.message, tone: 'error' });
      return;
    }
    await client.from('audit_log').insert({
      org_id: activeOrg.id,
      actor_id: user.id,
      action: 'workflow.restored',
      target_type: 'shared_workflow',
      target_id: row.id,
      metadata: { restoredFromVersion: entry.version, newVersion: nextVersion },
    });
    setHistoryWorkflow(null);
    await loadOrgDetails(activeOrg.id);
    toast(`Restored v${entry.version} as v${nextVersion}`, { tone: 'success' });
  };

  const handleDeleteSharedWorkflow = async (row: SharedWorkflowRow) => {
    const client = getSupabaseClient();
    if (!client || !activeOrg || !user) return;
    const { error } = await client.from('shared_workflows').delete().eq('id', row.id);
    if (error) {
      toast('Delete failed', { description: error.message, tone: 'error' });
      return;
    }
    await client.from('audit_log').insert({
      org_id: activeOrg.id,
      actor_id: user.id,
      action: 'workflow.deleted',
      target_type: 'shared_workflow',
      target_id: row.id,
      metadata: { name: row.name },
    });
    await loadOrgDetails(activeOrg.id);
    toast('Removed from Shared Library', { tone: 'info' });
  };

  const handleUseInWorkflows = (row: SharedWorkflowRow) => {
    const wfJson = row.workflow_json as unknown as WorkflowDefinition;
    const localCopy: WorkflowDefinition = {
      ...wfJson,
      id: `wf_shared_${row.id.slice(0, 8)}`,
      updatedAt: Date.now(),
    };
    try {
      saveWorkflowDefinition(localCopy);
      setSelectedWorkflowId(localCopy.id);
      setActiveNav('workflows');
      toast('Loaded shared workflow', {
        description: `${localCopy.name} (v${row.current_version}) ready to run on your local files.`,
        tone: 'success',
      });
    } catch {
      // Upgrade prompt handled cleanly inside saveWorkflowDefinition
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--line)] pb-5 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-label-subtle">Team workspace</p>
            <Badge surface="dark" tone="accent" showIcon={false}>
              Config-only sync
            </Badge>
          </div>
          <h1 className="mt-1.5 text-h2 text-[var(--ink)]">
            Shared Workflow Library & roles
          </h1>
          <p className="mt-1.5 max-w-[66ch] text-[15px] text-[var(--ink-2)]">
            Share validated cleaning, Check rule, and reconciliation workflows across your finance or ops team. Server checks reject any payload containing row data; spreadsheets never leave each member&apos;s device.
          </p>
        </div>

        <Segmented<TeamTab>
          ariaLabel="Team sections"
          surface="dark"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'library', label: `Shared Library (${sharedWorkflows.length})` },
            { value: 'members', label: `Members (${members.length})` },
            { value: 'activity', label: 'Activity log' },
          ]}
        />
      </div>

      {!user ? (
        <EmptyState
          title="Sign in to access Team workspaces"
          description="Your local workbench works signed-out, while Team seats, invitations, and the Shared Workflow Library require authentication."
          action={
            <div className="flex flex-wrap gap-2.5">
              <Link to="/sign-in?next=/app/team">
                <Button variant="primary" size="md" shape="pill" trailingIcon={<ArrowRight className="h-4 w-4" />}>
                  Sign in
                </Button>
              </Link>
              <Link to="/pricing">
                <Button variant="secondary" size="md" shape="pill">
                  View Team pricing
                </Button>
              </Link>
            </div>
          }
        />
      ) : loading ? (
        <Card radius="lg" surface="subtle" padding="lg">
          <p className="text-[14px] text-[var(--ink-2)]">Loading team workspaces…</p>
        </Card>
      ) : !activeOrg ? (
        <div className="grid gap-5 md:grid-cols-2">
          <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
            <div className="flex items-center gap-2.5">
              <Building2 className="h-5 w-5 text-[var(--lime)]" />
              <h2 className="font-display text-[19px] font-medium text-[var(--ink)]">
                Create an organisation
              </h2>
            </div>
            <p className="text-[13px] text-[var(--ink-2)]">
              Includes Shared Workflow Library, Owner/Admin/Member/Viewer roles, single-use invites, and team audit logs synced to Team billing seats.
            </p>
            <Input
              label="Organisation name"
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              placeholder="Acme Finance Ops"
            />
            <Button
              variant="primary"
              size="md"
              shape="pill"
              loading={busy}
              leadingIcon={<Plus className="h-4 w-4" />}
              onClick={() => void handleCreateOrg()}
            >
              {can('sharedLibrary') ? 'Create organisation' : 'Unlock Team plan to create'}
            </Button>
          </Card>

          <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
            <div className="flex items-center gap-2.5">
              <UserPlus className="h-5 w-5 text-[var(--ink-2)]" />
              <h2 className="font-display text-[19px] font-medium text-[var(--ink)]">
                Join with an invite link or token
              </h2>
            </div>
            <p className="text-[13px] text-[var(--ink-2)]">
              Already invited by an Admin or Owner? Paste the invite token here to join immediately.
            </p>
            <Input
              label="Invite token"
              value={manualInviteToken}
              onChange={(e) => setManualInviteToken(e.target.value)}
              placeholder="Paste single-use invite token"
            />
            <Button
              variant="secondary"
              size="md"
              shape="pill"
              loading={busy}
              disabled={!manualInviteToken.trim()}
              onClick={() => void handleAcceptInviteToken(manualInviteToken)}
            >
              Accept invitation
            </Button>
          </Card>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Active Organisation Bar */}
          <Card radius="md" surface="subtle" padding="md">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Select
                  aria-label="Select organisation"
                  value={activeOrg.id}
                  onChange={(e) => setSelectedOrgId(e.target.value)}
                  options={orgs.map((o) => ({ value: o.id, label: o.name }))}
                />
                <Badge surface="dark" tone="neutral" showIcon={false}>
                  Role: {myMember?.role ?? 'member'}
                </Badge>
                <span className="font-mono text-[12px] text-[var(--ink-2)] tabular-nums">
                  {members.length} / {activeOrg.seat_limit} billing seats used
                </span>
              </div>

              <div className="flex items-center gap-2">
                <Input
                  aria-label="Invite token"
                  value={manualInviteToken}
                  onChange={(e) => setManualInviteToken(e.target.value)}
                  placeholder="Join another invite token…"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!manualInviteToken.trim() || busy}
                  onClick={() => void handleAcceptInviteToken(manualInviteToken)}
                >
                  Join
                </Button>
              </div>
            </div>
          </Card>

          {/* TAB 1: SHARED WORKFLOW LIBRARY */}
          {tab === 'library' && (
            <div className="space-y-4">
              {canWriteLibrary && (
                <Card radius="lg" surface="subtle" padding="md">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex-1 max-w-md">
                      <Select
                        label="Publish local workflow config to team library"
                        value={publishWfId || savedWorkflows[0]?.id || ''}
                        onChange={(e) => setPublishWfId(e.target.value)}
                        options={
                          savedWorkflows.length > 0
                            ? savedWorkflows.map((w) => ({
                                value: w.id,
                                label: `${w.name} (${w.steps.length} steps)`,
                              }))
                            : [{ value: '', label: 'Save a local workflow first' }]
                        }
                      />
                    </div>
                    <Button
                      variant="primary"
                      size="md"
                      shape="pill"
                      disabled={savedWorkflows.length === 0 || busy}
                      leadingIcon={<Share2 className="h-4 w-4" />}
                      onClick={() => void handlePublishWorkflow()}
                    >
                      Publish config JSON
                    </Button>
                  </div>
                </Card>
              )}

              {sharedWorkflows.length === 0 ? (
                <EmptyState
                  title="Shared library is empty"
                  description="Publish any local workflow from your device to share exact cleaning, Check rules, and reconciliation configs with teammates."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {sharedWorkflows.map((wf) => (
                    <Card
                      key={wf.id}
                      radius="lg"
                      surface="subtle"
                      padding="lg"
                      className="flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-display text-[18px] font-medium text-[var(--ink)]">
                              {wf.name}
                            </h3>
                            <p className="mt-1 text-[13px] text-[var(--ink-2)]">
                              {wf.description || 'Shared team workflow definition'}
                            </p>
                          </div>
                          <Badge surface="dark" tone="accent" showIcon={false}>
                            v{wf.current_version}
                          </Badge>
                        </div>
                        <p className="text-[12px] text-[var(--ink-3)] tabular-nums">
                          Updated {new Date(wf.updated_at).toLocaleString()}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="primary"
                            size="sm"
                            shape="pill"
                            leadingIcon={<Play className="h-3.5 w-3.5" />}
                            onClick={() => handleUseInWorkflows(wf)}
                          >
                            Run in Workflows
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            shape="pill"
                            leadingIcon={<History className="h-3.5 w-3.5" />}
                            onClick={() => setHistoryWorkflow(wf)}
                          >
                            Versions ({Array.isArray(wf.workflow_versions) ? wf.workflow_versions.length : 1})
                          </Button>
                        </div>
                        {canWriteLibrary && (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete shared workflow ${wf.name}`}
                            onClick={() => void handleDeleteSharedWorkflow(wf)}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                          </Button>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 2: MEMBERS & INVITATIONS */}
          {tab === 'members' && (
            <div className="space-y-4">
              {isOwnerOrAdmin && (
                <Card radius="lg" surface="subtle" padding="lg" className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h2 className="font-display text-[18px] font-medium text-[var(--ink)]">
                        Invite a teammate
                      </h2>
                      <p className="text-[13px] text-[var(--ink-2)]">
                        Generates a single-use SHA-256 hashed invitation link capped to {activeOrg.seat_limit} billed seats.
                      </p>
                    </div>
                    <Users className="h-5 w-5 text-[var(--lime)]" />
                  </div>

                  <div className="grid gap-3 md:grid-cols-12">
                    <div className="md:col-span-6">
                      <Input
                        label="Colleague email"
                        type="email"
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="analyst@company.com"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Select
                        label="Role"
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(e.target.value as 'admin' | 'member' | 'viewer')
                        }
                        options={[
                          { value: 'member', label: 'Member (run & publish)' },
                          { value: 'viewer', label: 'Viewer (read-only)' },
                          { value: 'admin', label: 'Admin (manage team)' },
                        ]}
                      />
                    </div>
                    <div className="md:col-span-3 flex items-end">
                      <Button
                        variant="primary"
                        size="md"
                        shape="pill"
                        className="w-full"
                        loading={busy}
                        disabled={!inviteEmail.trim()}
                        leadingIcon={<UserPlus className="h-4 w-4" />}
                        onClick={() => void handleSendInvite()}
                      >
                        Create invite
                      </Button>
                    </div>
                  </div>

                  {latestInviteUrl && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[var(--lime)]/40 bg-[var(--surface-2)] px-3.5 py-2.5 text-[12px]">
                      <span className="font-mono text-[var(--ink)] break-all">
                        {latestInviteUrl}
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        leadingIcon={<Copy className="h-3.5 w-3.5" />}
                        onClick={() => {
                          void navigator.clipboard.writeText(latestInviteUrl);
                          toast('Invite link copied', { tone: 'success' });
                        }}
                      >
                        Copy link
                      </Button>
                    </div>
                  )}
                </Card>
              )}

              <Card radius="lg" surface="subtle" padding="lg">
                <div className="space-y-3">
                  {members.map((m) => (
                    <div
                      key={m.user_id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-[13px]"
                    >
                      <div className="flex items-center gap-2.5">
                        <ShieldCheck className="h-4 w-4 text-[var(--lime)]" />
                        <div>
                          <p className="font-mono text-[var(--ink)]">
                            {m.user_id === user.id ? `${m.user_id.slice(0, 8)}… (You)` : `${m.user_id.slice(0, 8)}…`}
                          </p>
                          <p className="text-[12px] text-[var(--ink-3)]">
                            Joined {new Date(m.created_at ?? m.joined_at ?? Date.now()).toLocaleDateString()}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        {isOwnerOrAdmin && m.role !== 'owner' ? (
                          <>
                            <Select
                              aria-label="Member role"
                              value={m.role}
                              onChange={(e) =>
                                void handleUpdateRole(m.user_id, e.target.value as OrgRole)
                              }
                              options={[
                                { value: 'admin', label: 'Admin' },
                                { value: 'member', label: 'Member' },
                                { value: 'viewer', label: 'Viewer' },
                              ]}
                            />
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label="Remove team member"
                              onClick={() => void handleRemoveMember(m.user_id)}
                            >
                              <Trash2 className="h-4 w-4 text-[var(--ink-3)]" />
                            </Button>
                          </>
                        ) : (
                          <Badge surface="dark" tone="neutral" showIcon={false}>
                            {m.role}
                          </Badge>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}

          {/* TAB 3: IMMUTABLE CONFIG AUDIT LOG */}
          {tab === 'activity' && (
            <Card radius="lg" surface="subtle" padding="lg" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-label-subtle">Configuration activity log (zero spreadsheet rows)</p>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--ink-3)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--lime)]" />
                  RLS enforced
                </span>
              </div>

              {auditLogs.length === 0 ? (
                <p className="text-[13px] text-[var(--ink-2)]">No activity recorded yet.</p>
              ) : (
                <ul className="divide-y divide-[var(--line)]">
                  {auditLogs.map((log) => (
                    <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-[13px]">
                      <div>
                        <span className="font-mono text-[var(--lime)]">{log.action}</span>
                        <span className="mx-2 text-[var(--ink-3)]">·</span>
                        <span className="text-[var(--ink)]">{log.target_type}</span>
                        {log.actor_id && (
                          <span className="ml-2 font-mono text-[11px] text-[var(--ink-3)]">
                            by {log.actor_id.slice(0, 8)}…
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[12px] text-[var(--ink-3)] tabular-nums">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>
      )}

      {/* Version History & Restore Modal */}
      <Modal
        open={Boolean(historyWorkflow)}
        onClose={() => setHistoryWorkflow(null)}
        title={historyWorkflow ? `Version history · ${historyWorkflow.name}` : 'Version history'}
        description="Restore any saved configuration revision as a new active version."
      >
        {historyWorkflow && (
          <div className="space-y-2.5 max-h-[360px] overflow-y-auto">
            {(
              (Array.isArray(historyWorkflow.workflow_versions)
                ? historyWorkflow.workflow_versions
                : []) as WorkflowVersionEntry[]
            )
              .slice()
              .reverse()
              .map((entry) => (
                <div
                  key={entry.version}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-2)] px-3.5 py-2.5 text-[13px]"
                >
                  <div>
                    <p className="font-medium text-[var(--ink)]">
                      Version {entry.version}{' '}
                      {entry.version === historyWorkflow.current_version ? '(Latest)' : ''}
                    </p>
                    <p className="text-[12px] text-[var(--ink-3)]">
                      {new Date(entry.updatedAt).toLocaleString()} · {entry.workflow?.steps?.length ?? 0} steps
                    </p>
                  </div>
                  {canWriteLibrary && entry.version !== historyWorkflow.current_version && (
                    <Button
                      variant="secondary"
                      size="sm"
                      leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}
                      onClick={() => void handleRestoreVersion(historyWorkflow, entry)}
                    >
                      Restore v{entry.version}
                    </Button>
                  )}
                </div>
              ))}
          </div>
        )}
      </Modal>
    </div>
  );
}
