# ALVEIL Billing & Entitlements Architecture

## 1. Merchant of Record (MoR) Selection

ALVEIL delegates payment collection, invoicing, global sales tax, EU/UK VAT, India GST calculation, chargebacks, and card compliance strictly to a hosted **Merchant of Record (MoR)**. No card number, billing address card vault, or payment instrument ever touches ALVEIL servers or browser code.

### Candidate Evaluation (Verified December 2026)

| Provider | Sole Proprietor / India Payouts | Global Sales Tax & VAT (MoR) | Seat Quantity Subscriptions | Sandbox / Test Mode | Status Decision |
| --- | --- | --- | --- | --- | --- |
| **Paddle Billing** | Yes — supports Indian sole proprietors and companies (wire transfer, Payoneer, PayPal) plus UPI Autopay & global cards. | Yes — acts as full Merchant of Record and remits VAT, US sales tax, and GST globally. | Yes — native `items[].quantity` per subscription seat, upgrade/proration & self-serve Customer Portal. | Yes — dedicated `sandbox-api.paddle.com` + sandbox checkout & webhook simulator. | **Selected Primary Adapter** (`src/billing/paddleAdapter.ts`) |
| **Polar.sh** | Yes — India payouts supported via Stripe Connect Express; supports UPI/INR & cards. | Yes — full MoR handling global tax & compliant customer invoices. | Yes — native seat-based recurring tiers & `customer.state_changed` webhooks. | Yes — isolated `sandbox.polar.sh` + `sandbox-api.polar.sh`. | **Documented Fallback** |
| **Lemon Squeezy** | Legacy Stripe Connect / PayPal payouts. | Legacy MoR. | Legacy `quantity` attribute. | Legacy test mode. | **Rejected** — closed new store signups in November 2026 and scheduled full shutdown on March 31, 2027. |

### Why Paddle Billing + Swappable Fallback

1. **India Entity Compatibility**: Paddle supports Indian sole proprietors directly (no US/Delaware entity required) and issues unified MoR payout settlements suitable for export-of-service accounting (e.g. LUT / FIRC documentation).
2. **All-In Fee Clarity**: Paddle charges a flat **5% + $0.50** per transaction with international cards included, predictable tax remittance, and built-in customer portal sessions for self-serve billing changes and VAT/GST invoice PDFs.
3. **Swappable Interface**: All billing logic sits behind `BillingProvider` in `src/billing/types.ts` (`createCheckout`, `createPortalSession`, `handleWebhook`, `reconcileSubscription`). Switching to **Polar.sh** requires implementing a single ~150-line adapter (`src/billing/polarAdapter.ts`) and swapping the factory binding in `src/billing/index.ts`.

---

## 2. Webhook Security, Idempotency & Reconciliation

- **Raw-Body HMAC Signature Verification**: `/api/billing/webhook` reads the exact unparsed HTTP body buffer (body parser disabled on the webhook route) and validates `Paddle-Signature: ts=<epoch>;h1=<hex>` using `HMAC-SHA256("${ts}:${rawBody}", PADDLE_WEBHOOK_SECRET)` with `crypto.timingSafeEqual`.
- **Replay Tolerance**: Events whose `ts` timestamp deviates by more than **300 seconds (5 minutes)** from server UTC are rejected with `401 Unauthorized`.
- **Idempotency (`billing_events`)**: Every verified webhook records `event_id` as the primary key in `public.billing_events`. Retried or duplicated deliveries return `200 OK` immediately without re-applying state mutations.
- **Out-of-Order Event Guard**: `public.subscriptions.last_event_at` tracks the provider timestamp of the latest applied event. Older events arriving late are logged as `ignored_stale` and cannot regress newer subscription status or seat quantities.
- **On-Demand Reconciliation**: `reconcileSubscriptionFromProvider()` queries Paddle `GET /subscriptions/:id` after checkout return (`/api/entitlement?reconcile=1` or manual support recovery) to rebuild authoritative database state if any webhook was delayed or dropped.

---

## 3. Honest Disclosure: Client vs. Server Enforcement

ALVEIL executes spreadsheet parsing, cleaning, validation, reconciliation, and audit pack generation **locally in browser Web Workers** so spreadsheet contents never leave the user's device. Because all local JavaScript runs on the user's machine:

- **Client-enforced / UX limits** (`maxRowsPerOperation`, `maxFilesPerRun`, local `auditPack` / `pdfReports` / `workflowTemplates` gates, monthly local usage counters): Signed inside a 7-day **EdDSA (`Ed25519`) JWT** issued by `/api/entitlement` and verified client-side with `jose` before execution (`CoreExecutor` refuses over-limit runs via `ExecContext`). **Be honest with users and auditors: determined technical users with local devtools can bypass client-side JavaScript checks on their own machine.** Client tokens prevent casual sharing errors and provide offline grace, not DRM.
- **Server-enforced capabilities** (`sharedLibrary`, `teamSeats`, team `invitations`, `organisations`, `audit_log`, CLI entitlement token issuance, 14-day trial eligibility, and subscription billing state): Enforced strictly on the server via Supabase Row Level Security (`is_org_member`, `has_org_role`, seat-cap triggers) and authenticated `/api/*` endpoints.

No customer spreadsheet bytes, rows, filenames, or financial cells are ever uploaded to ALVEIL servers or included in billing, entitlement, or usage payloads.
