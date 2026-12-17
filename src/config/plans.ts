export type PlanId = 'free' | 'pro' | 'business';

export interface PlanDefinition {
  id: PlanId;
  name: string;
  badge: string | null;
  audience: string;
  monthlyPriceLabel: string;
  annualPriceLabel: string;
  billingNote: string;
  localRowCapLabel: string;
  savedRecipesCapLabel: string;
  summary: string;
  capabilities: string[];
  ctaLabel: string;
}

export interface PlanComparisonRow {
  feature: string;
  free: string;
  pro: string;
  business: string;
}

export const PLANS_FOOTNOTE = 'Early-access pricing, subject to change.';

export const PLANS: PlanDefinition[] = [
  {
    id: 'free',
    name: 'Free',
    badge: null,
    audience: 'For individual operators',
    monthlyPriceLabel: '$0',
    annualPriceLabel: '$0',
    billingNote: 'Free to start, no account required',
    localRowCapLabel: 'Standard local row budget',
    savedRecipesCapLabel: 'Local session rules',
    summary:
      'Local browser import, preview, cleaning, two-file reconciliation, and standard export with zero uploads.',
    capabilities: [
      'CSV and XLSX import',
      'Grid preview & type inference',
      'Basic column cleaning',
      'Two-file reconciliation',
      'Basic validation rules',
      'Standard CSV & XLSX export',
    ],
    ctaLabel: 'Open the workbench',
  },
  {
    id: 'pro',
    name: 'Pro',
    badge: 'Early access',
    audience: 'For finance & ops analysts',
    monthlyPriceLabel: '$19',
    annualPriceLabel: '$15',
    billingNote: 'Placeholder early-access rate / mo',
    localRowCapLabel: 'Higher tested local limits',
    savedRecipesCapLabel: 'Unlimited synced recipes',
    summary:
      'Higher tested local limits, composite keys, advanced validation rules, saved recipes, and detailed audit reports.',
    capabilities: [
      'Higher tested local limits',
      'Composite multi-column keys',
      'Advanced cleaning & tolerance rules',
      'Saved & synced recipes (config only)',
      'Multi-file merge workflows',
      'Detailed audit reports',
    ],
    ctaLabel: 'Join the Pro waitlist',
  },
  {
    id: 'business',
    name: 'Business',
    badge: 'Later',
    audience: 'For operations teams',
    monthlyPriceLabel: '$49',
    annualPriceLabel: '$39',
    billingNote: 'Placeholder early-access rate / seat',
    localRowCapLabel: 'Full streaming memory profile',
    savedRecipesCapLabel: 'Shared team recipe library',
    summary:
      'Shared schema recipes, team rule governance, and workspace controls without uploading customer spreadsheets.',
    capabilities: [
      'Everything in Pro',
      'Shared team recipe library',
      'Team role & governance controls',
      'Locked validation rule packs',
      'Standardised export templates',
      'Priority support via heyarkvoid@gmail.com',
    ],
    ctaLabel: 'Join the Business waitlist',
  },
];

export const PLAN_COMPARISON: PlanComparisonRow[] = [
  {
    feature: 'Browser-local processing (zero upload)',
    free: 'Included',
    pro: 'Included',
    business: 'Included',
  },
  {
    feature: 'CSV & XLSX import and preview',
    free: 'Included',
    pro: 'Included',
    business: 'Included',
  },
  {
    feature: 'Tested row capacity',
    free: 'Standard tier',
    pro: 'Higher tested limits',
    business: 'Highest streaming tier',
  },
  {
    feature: 'Matching keys',
    free: 'Single key',
    pro: 'Composite keys + tolerances',
    business: 'Composite keys + shared templates',
  },
  {
    feature: 'Validation & cleaning rules',
    free: 'Basic rules',
    pro: 'Advanced rule packs',
    business: 'Locked team rule packs',
  },
  {
    feature: 'Saved recipes (configuration only)',
    free: 'Local session',
    pro: 'Synced across devices',
    business: 'Shared across team',
  },
  {
    feature: 'Multi-file workflows & detailed reports',
    free: 'Standard export',
    pro: 'Included',
    business: 'Included',
  },
  {
    feature: 'Team controls & permissions',
    free: '—',
    pro: '—',
    business: 'Included (Later)',
  },
];
