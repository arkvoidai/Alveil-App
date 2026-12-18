import crypto from 'node:crypto';
import { z } from 'zod';
import { getBillingProvider, WebhookSignatureError, BillingConfigurationError } from '../billing';
import { sanitizeAnalyticsPayload } from '../analytics/allowlist';
import {
  processBillingWebhook,
  reconcileSubscriptionFromProvider,
} from './billingWebhookProcessor';
import {
  resolveAuthoritativeEntitlementForUser,
  signEntitlementJwt,
  startNoCardProTrial,
  syncIntegerUsageCounter,
} from './entitlementServer';
import {
  assertCsrfSafe,
  checkRateLimit,
  clientIpKey,
  handlePreflightIfOptions,
  HttpRouteError,
  parseJsonBody,
  readRawBody,
  requireAuthenticatedCaller,
  sendJson,
  type ServerRequestLike,
  type ServerResponseLike,
} from './security';
import {
  createSupabaseBillingStore,
  getSupabaseAdmin,
  isSupabaseAdminConfigured,
} from './supabaseAdmin';

const checkoutSchema = z.object({
  plan: z.enum(['pro', 'team']),
  interval: z.enum(['monthly', 'annual']),
  quantity: z.number().int().min(1).max(100).optional(),
  returnUrl: z.string().url().optional(),
});

const entitlementActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('start-trial') }),
  z.object({
    action: z.literal('sync-usage'),
    monthKey: z.string().regex(/^\d{4}-\d{2}$/),
    rowsProcessed: z.number().int().min(0).max(50_000_000),
    operationsRun: z.number().int().min(0).max(1_000_000),
  }),
]);

const deleteAccountSchema = z.object({
  confirm: z.literal('DELETE'),
});

const teamInviteSchema = z.object({
  orgId: z.string().uuid(),
  email: z.string().email().max(320),
  role: z.enum(['admin', 'member', 'viewer']),
});

const teamAcceptSchema = z.object({
  token: z.string().min(16).max(256),
});

const feedbackSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  page: z.string().trim().min(1).max(120),
  appVersion: z.string().trim().min(1).max(40),
});

function handleRouteError(res: ServerResponseLike, err: unknown): void {
  if (err instanceof HttpRouteError) {
    sendJson(res, err.statusCode, { error: err.message });
    return;
  }
  if (err instanceof WebhookSignatureError) {
    sendJson(res, 401, { error: err.message });
    return;
  }
  if (err instanceof BillingConfigurationError) {
    sendJson(res, 503, { error: err.message });
    return;
  }
  const message =
    err instanceof Error ? err.message : 'Unexpected server error.';
  sendJson(res, 500, { error: message });
}

export async function handleBillingCheckout(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);
    const rl = await checkRateLimit({
      scopeKey: `checkout:${caller.userId}`,
      limit: 12,
      windowSeconds: 60,
    });
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      throw new HttpRouteError(429, 'Too many checkout requests. Please wait a minute.');
    }

    const body = await parseJsonBody(req, checkoutSchema);
    const admin = getSupabaseAdmin();
    const { data: customer } = await admin
      .from('billing_customers')
      .select('provider_customer_id')
      .eq('user_id', caller.userId)
      .maybeSingle();

    const provider = getBillingProvider();
    const url = await provider.createCheckout(
      {
        userId: caller.userId,
        email: caller.email,
        providerCustomerId: (customer?.provider_customer_id as string | undefined) ?? null,
        returnUrl: body.returnUrl,
      },
      body.plan,
      body.interval,
      body.plan === 'team' ? Math.max(2, body.quantity ?? 3) : 1,
    );

    sendJson(res, 200, { url, provider: provider.id });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleBillingPortal(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);
    const admin = getSupabaseAdmin();
    const { data: customer } = await admin
      .from('billing_customers')
      .select('provider_customer_id')
      .eq('user_id', caller.userId)
      .maybeSingle();

    if (!customer?.provider_customer_id) {
      throw new HttpRouteError(
        404,
        'No active billing customer record found yet. Complete a subscription checkout first.',
      );
    }

    const provider = getBillingProvider();
    const url = await provider.createPortalSession({
      userId: caller.userId,
      email: caller.email,
      providerCustomerId: customer.provider_customer_id as string,
    });

    sendJson(res, 200, { url, provider: provider.id });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleBillingWebhook(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    if (!isSupabaseAdminConfigured()) {
      throw new HttpRouteError(503, 'Supabase service role is not configured.');
    }
    const rawBody = await readRawBody(req, 512_000);
    const provider = getBillingProvider();
    const store = createSupabaseBillingStore(getSupabaseAdmin());
    const outcomes = await processBillingWebhook({
      provider,
      rawBody,
      headers: req.headers,
      store,
    });
    sendJson(res, 200, { received: true, outcomes });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleEntitlement(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'GET' && req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);

    if (req.method === 'POST') {
      const rl = await checkRateLimit({
        scopeKey: `entitlement-post:${caller.userId}`,
        limit: 30,
        windowSeconds: 60,
      });
      if (!rl.allowed) {
        res.setHeader('Retry-After', String(rl.retryAfterSeconds));
        throw new HttpRouteError(429, 'Rate limit exceeded.');
      }

      const action = await parseJsonBody(req, entitlementActionSchema);
      if (action.action === 'start-trial') {
        await startNoCardProTrial(caller.userId);
      } else if (action.action === 'sync-usage') {
        await syncIntegerUsageCounter({
          userId: caller.userId,
          monthKey: action.monthKey,
          rowsProcessed: action.rowsProcessed,
          operationsRun: action.operationsRun,
        });
      }
    } else if (req.url && req.url.includes('reconcile=1')) {
      const admin = getSupabaseAdmin();
      const { data: subRow } = await admin
        .from('subscriptions')
        .select('provider_subscription_id')
        .eq('user_id', caller.userId)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (subRow?.provider_subscription_id) {
        const provider = getBillingProvider();
        const store = createSupabaseBillingStore(admin);
        await reconcileSubscriptionFromProvider({
          provider,
          providerSubscriptionId: subRow.provider_subscription_id as string,
          store,
        }).catch(() => null);
      }
    }

    const state = await resolveAuthoritativeEntitlementForUser(caller.userId);
    const signed = await signEntitlementJwt({
      userId: caller.userId,
      plan: state.plan,
      status: state.status,
      billingInterval: state.billingInterval,
      seatQuantity: state.seatQuantity,
      trialEndsAt: state.trialEndsAt,
      currentPeriodEnd: state.currentPeriodEnd,
      cancelAtPeriodEnd: state.cancelAtPeriodEnd,
    });

    sendJson(res, 200, {
      token: signed.token,
      entitlement: signed.payload,
      publicJwk: signed.publicJwk,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleAccountExport(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'GET') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    const caller = await requireAuthenticatedCaller(req);
    const admin = getSupabaseAdmin();

    const [
      { data: profile },
      { data: subscriptions },
      { data: recipes },
      { data: usage },
      { data: memberships },
    ] = await Promise.all([
      admin.from('profiles').select('*').eq('id', caller.userId).maybeSingle(),
      admin.from('subscriptions').select('*').eq('user_id', caller.userId),
      admin.from('recipes').select('*').eq('user_id', caller.userId),
      admin.from('usage_counters').select('*').eq('user_id', caller.userId),
      admin
        .from('org_members')
        .select('org_id, role, joined_at')
        .eq('user_id', caller.userId),
    ]);

    const orgIds = (memberships ?? []).map((m) => m.org_id as string);
    const { data: sharedWorkflows } =
      orgIds.length > 0
        ? await admin
            .from('shared_workflows')
            .select('id, org_id, workflow_slug, name, version, config, created_at')
            .in('org_id', orgIds)
            .eq('created_by', caller.userId)
        : { data: [] };

    const payload = {
      exportedAt: new Date().toISOString(),
      notice:
        'Contains account profile, subscription metadata, configuration recipes/workflows, and integer usage counts only. ALVEIL never stores spreadsheet rows.',
      account: {
        id: caller.userId,
        email: caller.email,
        profile: profile ?? null,
      },
      subscriptions: subscriptions ?? [],
      usageCounters: usage ?? [],
      recipes: recipes ?? [],
      teamMemberships: memberships ?? [],
      authoredSharedWorkflows: sharedWorkflows ?? [],
    };

    res.setHeader(
      'Content-Disposition',
      `attachment; filename="alveil-account-export-${caller.userId.slice(0, 8)}.json"`,
    );
    sendJson(res, 200, payload);
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleAccountDelete(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);
    const rl = await checkRateLimit({
      scopeKey: `account-delete:${caller.userId}`,
      limit: 5,
      windowSeconds: 300,
    });
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      throw new HttpRouteError(429, 'Too many deletion attempts. Wait 5 minutes.');
    }

    await parseJsonBody(req, deleteAccountSchema);
    const admin = getSupabaseAdmin();

    // Delete owned team records and user-scoped metadata before deleting auth user
    await admin.from('recipes').delete().eq('user_id', caller.userId);
    await admin.from('org_members').delete().eq('user_id', caller.userId);
    await admin.from('organisations').delete().eq('owner_user_id', caller.userId);
    await admin.from('usage_counters').delete().eq('user_id', caller.userId);
    await admin.from('subscriptions').delete().eq('user_id', caller.userId);
    await admin.from('billing_customers').delete().eq('user_id', caller.userId);
    await admin.from('profiles').delete().eq('id', caller.userId);

    const { error: deleteErr } = await admin.auth.admin.deleteUser(caller.userId);
    if (deleteErr) {
      throw new HttpRouteError(500, `Unable to delete auth user: ${deleteErr.message}`);
    }

    sendJson(res, 200, { deleted: true, userId: caller.userId });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleTeamInvite(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);
    const rl = await checkRateLimit({
      scopeKey: `team-invite:${caller.userId}`,
      limit: 20,
      windowSeconds: 300,
    });
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      throw new HttpRouteError(429, 'Invitation rate limit reached. Try again later.');
    }

    const body = await parseJsonBody(req, teamInviteSchema);
    const admin = getSupabaseAdmin();

    // Verify caller has owner or admin role in target org
    const { data: membership } = await admin
      .from('org_members')
      .select('role')
      .eq('org_id', body.orgId)
      .eq('user_id', caller.userId)
      .maybeSingle();

    if (!membership || (membership.role !== 'owner' && membership.role !== 'admin')) {
      throw new HttpRouteError(403, 'Only organisation owners or admins can invite members.');
    }

    const { data: org } = await admin
      .from('organisations')
      .select('seat_limit')
      .eq('id', body.orgId)
      .maybeSingle();
    const { count: currentMembers } = await admin
      .from('org_members')
      .select('user_id', { count: 'exact', head: true })
      .eq('org_id', body.orgId);

    if (org && (currentMembers ?? 0) >= Number(org.seat_limit ?? 1)) {
      throw new HttpRouteError(
        409,
        `Seat limit (${org.seat_limit}) reached. Add seats in Billing before inviting more members.`,
      );
    }

    const rawToken = crypto.randomBytes(24).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    const { data: inserted, error: invErr } = await admin
      .from('invitations')
      .insert({
        org_id: body.orgId,
        email: body.email.toLowerCase(),
        role: body.role,
        token_hash: tokenHash,
        invited_by: caller.userId,
        expires_at: expiresAt,
      })
      .select('id, email, role, expires_at')
      .single();

    if (invErr) {
      throw new HttpRouteError(400, invErr.message);
    }

    await admin.from('audit_log').insert({
      org_id: body.orgId,
      actor_user_id: caller.userId,
      action: 'member_invited',
      target_type: 'invitation',
      target_id: inserted.id as string,
      summary: `Invited team member as ${body.role}`,
    });

    const appUrl = (process.env.APP_URL ?? 'http://localhost:3000').replace(/\/$/, '');
    sendJson(res, 200, {
      invitation: inserted,
      inviteUrl: `${appUrl}/app/team?invite=${encodeURIComponent(rawToken)}`,
      token: rawToken,
    });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleTeamAccept(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const caller = await requireAuthenticatedCaller(req);
    const rl = await checkRateLimit({
      scopeKey: `team-accept:${caller.userId}:${clientIpKey(req)}`,
      limit: 10,
      windowSeconds: 300,
    });
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      throw new HttpRouteError(429, 'Too many invite attempts. Please wait.');
    }

    const body = await parseJsonBody(req, teamAcceptSchema);
    const tokenHash = crypto
      .createHash('sha256')
      .update(body.token.trim())
      .digest('hex');

    const admin = getSupabaseAdmin();
    const { data: invite } = await admin
      .from('invitations')
      .select('*')
      .eq('token_hash', tokenHash)
      .maybeSingle();

    if (!invite) {
      throw new HttpRouteError(404, 'Invitation link is invalid or was revoked.');
    }
    if (invite.accepted_at) {
      throw new HttpRouteError(409, 'This single-use invitation has already been accepted.');
    }
    if (Date.parse(invite.expires_at as string) <= Date.now()) {
      throw new HttpRouteError(410, 'This invitation has expired.');
    }

    const { error: memberErr } = await admin.from('org_members').insert({
      org_id: invite.org_id,
      user_id: caller.userId,
      role: invite.role,
      invited_by: invite.invited_by,
    });

    if (memberErr) {
      throw new HttpRouteError(409, memberErr.message);
    }

    await admin
      .from('invitations')
      .update({ accepted_at: new Date().toISOString() })
      .eq('id', invite.id);

    await admin.from('audit_log').insert({
      org_id: invite.org_id,
      actor_user_id: caller.userId,
      action: 'member_joined',
      target_type: 'member',
      target_id: caller.userId,
      summary: `Joined organisation as ${invite.role}`,
    });

    sendJson(res, 200, { joinedOrgId: invite.org_id, role: invite.role });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleAnalytics(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const raw = await parseJsonBody(
      req,
      z.object({
        event: z.string(),
        props: z.record(z.string(), z.unknown()).optional(),
      }),
    );
    const sanitized = sanitizeAnalyticsPayload(raw.event, raw.props);
    if (!sanitized) {
      throw new HttpRouteError(400, 'Event name is not in the privacy allowlist.');
    }
    if (isSupabaseAdminConfigured()) {
      await getSupabaseAdmin().from('telemetry_events').insert({
        event_name: sanitized.event,
        props: sanitized.props,
      });
    }
    sendJson(res, 202, { accepted: true, event: sanitized.event });
  } catch (err) {
    handleRouteError(res, err);
  }
}

export async function handleFeedback(
  req: ServerRequestLike,
  res: ServerResponseLike,
): Promise<void> {
  if (handlePreflightIfOptions(req, res)) return;
  try {
    if (req.method !== 'POST') {
      throw new HttpRouteError(405, 'Method not allowed.');
    }
    assertCsrfSafe(req);
    const rl = await checkRateLimit({
      scopeKey: `feedback:${clientIpKey(req)}`,
      limit: 10,
      windowSeconds: 300,
    });
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSeconds));
      throw new HttpRouteError(429, 'Too many feedback submissions. Please wait.');
    }

    const body = await parseJsonBody(req, feedbackSchema);
    let userId: string | null = null;
    try {
      const caller = await requireAuthenticatedCaller(req);
      userId = caller.userId;
    } catch {
      userId = null;
    }

    if (isSupabaseAdminConfigured()) {
      await getSupabaseAdmin().from('feedback').insert({
        user_id: userId,
        message: body.message,
        page: body.page,
        app_version: body.appVersion,
      });
    }

    sendJson(res, 201, { received: true });
  } catch (err) {
    handleRouteError(res, err);
  }
}
