export type PlanId = 'free' | 'pro' | 'team';
export type PaidPlanId = 'pro' | 'team';
export type BillingInterval = 'monthly' | 'annual';

export type FeatureKey =
  | 'auditPack'
  | 'pdfReports'
  | 'workflowTemplates'
  | 'watchFolder'
  | 'cliAccess'
  | 'aiAssist'
  | 'sharedLibrary';

export type LimitKey =
  | 'maxRowsPerOperation'
  | 'maxFilesPerRun'
  | 'savedWorkflows'
  | 'projects'
  | 'teamSeats';

export type EntitlementKey = FeatureKey | LimitKey;

export type FeatureMap = Record<FeatureKey, boolean>;
export type LimitMap = Record<LimitKey, number | null>;

export interface PlanDefinition {
  id: PlanId;
  name: string;
  badge: string | null;
  audience: string;
  monthlyPriceUsd: number;
  annualMonthlyPriceUsd: number;
  monthlyPriceLabel: string;
  annualPriceLabel: string;
  billingNote: string;
  pricingTierNotice: string;
  perSeat: boolean;
  defaultSeats: number;
  minSeats: number;
  maxSeats: number;
  trialDays: number;
  localRowCapLabel: string;
  savedRecipesCapLabel: string;
  savedWorkflowsCapLabel: string;
  savedProjectsCapLabel: string;
  /** Back-compat aliases derived directly from limits */
  maxSavedWorkflows: number | null;
  maxSavedProjects: number | null;
  features: FeatureMap;
  limits: LimitMap;
  summary: string;
  capabilities: string[];
  ctaLabel: string;
}

export interface PlanComparisonRow {
  feature: string;
  entitlementKey?: EntitlementKey;
  enforcement: 'Client + UX' | 'Server + Client' | 'Server-enforced';
  free: string;
  pro: string;
  team: string;
}

export const PLANS_FOOTNOTE =
  'Early-access pricing in USD (applicable sales tax, VAT, or GST calculated at checkout by Paddle, Merchant of Record).';

export const EARLY_ACCESS_LABEL = 'Early-access pricing';

export const PRO_TRIAL_DAYS = 14;

export const PLANS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    badge: null,
    audience: 'For first jobs & individual operators',
    monthlyPriceUsd: 0,
    annualMonthlyPriceUsd: 0,
    monthlyPriceLabel: '$0',
    annualPriceLabel: '$0',
    billingNote: 'Free forever · no card or account required',
    pricingTierNotice: 'Early-access pricing',
    perSeat: false,
    defaultSeats: 1,
    minSeats: 1,
    maxSeats: 1,
    trialDays: 0,
    localRowCapLabel: '25,000 rows per operation',
    savedRecipesCapLabel: 'Local session rules',
    savedWorkflowsCapLabel: 'Up to 2 saved workflows',
    savedProjectsCapLabel: 'Up to 2 encrypted local projects',
    maxSavedWorkflows: 2,
    maxSavedProjects: 2,
    features: {
      auditPack: false,
      pdfReports: false,
      workflowTemplates: false,
      watchFolder: false,
      cliAccess: false,
      aiAssist: false,
      sharedLibrary: false,
    },
    limits: {
      maxRowsPerOperation: 25_000,
      maxFilesPerRun: 2,
      savedWorkflows: 2,
      projects: 2,
      teamSeats: 1,
    },
    summary:
      'Complete a full first job locally: CSV/XLSX import, cleaning, validation checks, two-file reconciliation, and standard CSV/XLSX export.',
    capabilities: [
      'Up to 25,000 rows per operation · 2 files per run',
      'Full cleaning, Check rules & two-file reconciliation',
      'Standard CSV & XLSX reconciliation exports',
      'Up to 2 local saved workflows & 2 local projects',
      'Runs 100% signed-out in browser RAM',
    ],
    ctaLabel: 'Open the workbench',
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: '14-day free trial',
    audience: 'For finance & operations analysts',
    monthlyPriceUsd: 19,
    annualMonthlyPriceUsd: 15,
    monthlyPriceLabel: '$19',
    annualPriceLabel: '$15',
    billingNote: 'per month · early-access pricing',
    pricingTierNotice: 'Early-access pricing · no card for 14-day trial',
    perSeat: false,
    defaultSeats: 1,
    minSeats: 1,
    maxSeats: 1,
    trialDays: PRO_TRIAL_DAYS,
    localRowCapLabel: '250,000 rows per operation',
    savedRecipesCapLabel: 'Unlimited synced rule packs',
    savedWorkflowsCapLabel: 'Unlimited saved workflows',
    savedProjectsCapLabel: 'Unlimited local projects',
    maxSavedWorkflows: null,
    maxSavedProjects: null,
    features: {
      auditPack: true,
      pdfReports: true,
      workflowTemplates: true,
      watchFolder: true,
      cliAccess: true,
      aiAssist: true,
      sharedLibrary: false,
    },
    limits: {
      maxRowsPerOperation: 250_000,
      maxFilesPerRun: 10,
      savedWorkflows: null,
      projects: null,
      teamSeats: 1,
    },
    summary:
      'Repeatable automation, cryptographic Audit Packs, Unicode PDF summaries, templates, and signed CLI/watch capabilities.',
    capabilities: [
      'Up to 250,000 rows per operation · 10 files per run',
      'Unlimited saved workflows, projects & drift alerts',
      'Cryptographic Audit Pack (.zip) & verifier',
      'One-page Unicode PDF executive summaries',
      'Industry workflow templates, watch folder & signed CLI access',
    ],
    ctaLabel: 'Start 14-day Pro trial',
  },
  {
    id: 'team',
    name: 'Team',
    badge: 'Per seat',
    audience: 'For finance & ops teams',
    monthlyPriceUsd: 49,
    annualMonthlyPriceUsd: 39,
    monthlyPriceLabel: '$49',
    annualPriceLabel: '$39',
    billingNote: 'per seat / month · early-access pricing',
    pricingTierNotice: 'Early-access pricing · seat quantity synced to billing',
    perSeat: true,
    defaultSeats: 3,
    minSeats: 2,
    maxSeats: 100,
    trialDays: 0,
    localRowCapLabel: '500,000 rows per operation',
    savedRecipesCapLabel: 'Shared team workflow library',
    savedWorkflowsCapLabel: 'Unlimited shared team workflows',
    savedProjectsCapLabel: 'Unlimited local projects + org vault configs',
    maxSavedWorkflows: null,
    maxSavedProjects: null,
    features: {
      auditPack: true,
      pdfReports: true,
      workflowTemplates: true,
      watchFolder: true,
      cliAccess: true,
      aiAssist: true,
      sharedLibrary: true,
    },
    limits: {
      maxRowsPerOperation: 500_000,
      maxFilesPerRun: 25,
      savedWorkflows: null,
      projects: null,
      teamSeats: 3,
    },
    summary:
      'Shared configuration library, role-based access (Owner, Admin, Member, Viewer), invitations, and configuration audit logs.',
    capabilities: [
      'Everything in Pro up to 500,000 rows & 25 files per run',
      'Server-enforced Shared Workflow Library with version history',
      'Role-based seats (Owner, Admin, Member, Viewer)',
      'Single-use hashed team invites synced with billing seats',
      'Immutable team config audit log (zero row data uploaded)',
    ],
    ctaLabel: 'Upgrade to Team',
  },
];

export const PLAN_COMPARISON: PlanComparisonRow[] = [
  {
    feature: 'Browser-local spreadsheet execution',
    enforcement: 'Client + UX',
    free: 'Included',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'Max rows per operation (maxRowsPerOperation)',
    entitlementKey: 'maxRowsPerOperation',
    enforcement: 'Client + UX',
    free: '25,000 rows',
    pro: '250,000 rows',
    team: '500,000 rows',
  },
  {
    feature: 'Max files per run (maxFilesPerRun)',
    entitlementKey: 'maxFilesPerRun',
    enforcement: 'Client + UX',
    free: '2 files',
    pro: '10 files',
    team: '25 files',
  },
  {
    feature: 'Saved workflows (savedWorkflows)',
    entitlementKey: 'savedWorkflows',
    enforcement: 'Server + Client',
    free: 'Up to 2',
    pro: 'Unlimited',
    team: 'Unlimited',
  },
  {
    feature: 'Encrypted local projects (projects)',
    entitlementKey: 'projects',
    enforcement: 'Client + UX',
    free: 'Up to 2',
    pro: 'Unlimited',
    team: 'Unlimited',
  },
  {
    feature: 'Workflow template packs (workflowTemplates)',
    entitlementKey: 'workflowTemplates',
    enforcement: 'Client + UX',
    free: '—',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'One-page Unicode PDF reports (pdfReports)',
    entitlementKey: 'pdfReports',
    enforcement: 'Client + UX',
    free: '—',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'Cryptographic Audit Pack .zip (auditPack)',
    entitlementKey: 'auditPack',
    enforcement: 'Client + UX',
    free: '—',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'Watch folder & signed CLI tokens (watchFolder, cliAccess)',
    entitlementKey: 'cliAccess',
    enforcement: 'Server + Client',
    free: '—',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'Local rule assist helpers (aiAssist)',
    entitlementKey: 'aiAssist',
    enforcement: 'Server + Client',
    free: '—',
    pro: 'Included',
    team: 'Included',
  },
  {
    feature: 'Team seats (teamSeats)',
    entitlementKey: 'teamSeats',
    enforcement: 'Server-enforced',
    free: '1 seat',
    pro: '1 seat',
    team: '2–100 billed seats',
  },
  {
    feature: 'Shared Workflow Library & org audit log (sharedLibrary)',
    entitlementKey: 'sharedLibrary',
    enforcement: 'Server-enforced',
    free: '—',
    pro: '—',
    team: 'Included',
  },
];

export function normalizePlanId(raw: string | null | undefined): PlanId {
  if (raw === 'pro') return 'pro';
  if (raw === 'team' || raw === 'business') return 'team';
  return 'free';
}

export function getPlanDefinition(planId: PlanId | string | null | undefined): PlanDefinition {
  const normalized = normalizePlanId(planId);
  return PLANS.find((p) => p.id === normalized) ?? PLANS[0]!;
}

export function resolvePlanEntitlements(
  planId: PlanId | string | null | undefined,
  seatQuantity?: number,
): { plan: PlanId; features: FeatureMap; limits: LimitMap } {
  const plan = getPlanDefinition(planId);
  const resolvedSeats =
    plan.id === 'team' && typeof seatQuantity === 'number' && seatQuantity >= 1
      ? Math.min(plan.maxSeats, Math.max(1, Math.floor(seatQuantity)))
      : plan.limits.teamSeats ?? 1;

  return {
    plan: plan.id,
    features: { ...plan.features },
    limits: {
      ...plan.limits,
      teamSeats: resolvedSeats,
    },
  };
}

export function formatPlanTotalPrice(
  plan: PlanDefinition,
  interval: BillingInterval,
  seats = plan.defaultSeats,
): { unitUsd: number; totalUsd: number; suffix: string } {
  const unitUsd =
    interval === 'monthly' ? plan.monthlyPriceUsd : plan.annualMonthlyPriceUsd;
  const count = plan.perSeat ? Math.max(plan.minSeats, Math.min(plan.maxSeats, seats)) : 1;
  const totalUsd = unitUsd * count;
  const suffix = plan.perSeat
    ? interval === 'monthly'
      ? '/mo total'
      : '/mo billed annually'
    : interval === 'monthly'
      ? '/mo'
      : '/mo billed annually';
  return { unitUsd, totalUsd, suffix };
}
