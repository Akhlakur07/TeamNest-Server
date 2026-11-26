# TeamNest — Backend API

RESTful multi-tenant SaaS backend powering **TeamNest** — providing tenant-isolated organization workspaces, Firebase Authentication + role-based access control (RBAC), Stripe subscription billing and webhooks, team member invitations, and platform analytics.

- **Live Web App:** [https://team-nest-front.vercel.app/](https://team-nest-front.vercel.app/)
- **Live API:** [https://team-nest-server.vercel.app](https://team-nest-server.vercel.app)
- **Frontend Repository:** [Akhlakur07/TeamNest-Front](https://github.com/Akhlakur07/TeamNest-Front)

---

## Key Features

- **Multi-Tenant Data Isolation:** Organizations, subscriptions, members, invitations, payments, and transactions are strictly scoped by `orgId`.
- **Firebase Auth + RBAC Middleware:** Verifies Firebase ID tokens via `firebase-admin` and enforces role permissions (`platform_admin`, `org_admin`, `org_member`) as well as suspended-user and suspended-organization checks.
- **Stripe Subscriptions & Billing:**
  - Free-tier instant workspace activation and paid-tier onboarding via Stripe Hosted Checkout.
  - Plan upgrades/downgrades with proration, period-end cancellation/reactivation, and Stripe Billing Portal sessions.
  - Idempotent Stripe webhook handling (`WebhookLog`) with atomic MongoDB transactions for `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `customer.subscription.updated`, and `customer.subscription.deleted`.
- **Team Invitations & Seat Enforcement:** Tokenized expiring invite links, seat capacity guards (`maxMembers`), role promotion/demotion, and safe last-admin protection.
- **Email Transport:** Nodemailer SMTP in production with an automatic JSON preview transport (`preview-emails/` locally or `/tmp` fallback in serverless) when `SMTP_HOST` is unset.
- **Security Hardening:** Helmet security headers, normalized multi-origin CORS allow-list (`FRONTEND_URL` + `CORS_ORIGINS`), `100kb` JSON payload limit, raw body capture for Stripe signatures, and endpoint rate limiters.

---

## Tech Stack

- **Runtime & Framework:** Node.js 22+, Express 5
- **Database:** MongoDB Atlas & Mongoose 9
- **Authentication:** Firebase Admin SDK (`firebase-admin`)
- **Payments:** Stripe (`stripe`)
- **Validation:** Zod 4
- **Email:** Nodemailer
- **Security:** `helmet`, `cors`, `express-rate-limit`
- **Deployment:** Vercel Serverless Functions (`@vercel/node`)

---

## Project Structure

```text
teamnest-back/
├── api/index.js               # Vercel serverless Express wrapper + DB connection pooling
├── config/
│   ├── db.js                  # Mongoose connection helper (local server)
│   ├── email.js               # Nodemailer SMTP / preview transport setup
│   ├── env.js                 # Environment parsing, CORS origins & proxy config
│   ├── firebaseAdmin.js       # Firebase Admin initialization (JSON env or key file)
│   └── stripe.js              # Stripe SDK client
├── controllers/               # Route handlers (auth, registration, billing, members, admin, etc.)
├── middleware/                # authenticate, authorize, errorHandler, notFound
├── models/                    # Mongoose schemas (Organization, User, Plan, Subscription, Payment, Transaction, Invitation, WebhookLog)
├── routes/                    # Express route modules mounted under /api
├── seed/seed.js               # Idempotent plan + platform admin seeder
├── services/                  # Business logic (authService, emailService, memberService, stripeService, subscriptionService)
├── test/                      # End-to-end API test suites + run-all.js runner
├── utils/                     # ApiError & response serializers
├── app.js                     # Express app configuration
├── index.js                   # Local development server entry point
└── vercel.json                # Vercel routing & serverless function config
```

---

## API Reference

All endpoints are mounted under `/api`.

### Health & Plans
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | API health check |
| `GET` | `/api/plans` | Public | List enabled subscription plans |
| `GET` | `/api/plans/:id` | Public | Get single plan details |
| `GET` | `/api/plans/manage` | `platform_admin` | List all plans (including disabled) |
| `POST` | `/api/plans` | `platform_admin` | Create a plan & sync Stripe price |
| `PATCH` | `/api/plans/:id` | `platform_admin` | Update or toggle a plan |

### Authentication & Registration
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Register a new organization & admin user |
| `POST` | `/api/auth/login` | Public | Verify Firebase token & fetch user/org profile |
| `POST` | `/api/auth/join` | Public | Create account & accept member invitation token |
| `POST` | `/api/auth/password-reset` | Public | Generate password reset link |
| `GET` | `/api/auth/registration/status` | Public | Poll onboarding status by `orgId` |
| `GET` | `/api/auth/registration-status` | Authenticated | Get current org onboarding status |
| `POST` | `/api/auth/retry-checkout` | Authenticated | Create a fresh Stripe Checkout session for pending org |
| `GET` | `/api/auth/me` | Authenticated | Return current user & organization profile |

### Account, Members, Billing & Transactions
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `PATCH` | `/api/account/profile` | Authenticated | Update own display name |
| `POST` | `/api/account/change-password` | Authenticated | Verify current password & update Firebase password |
| `PATCH` | `/api/account/organization-profile` | `org_admin` | Update organization contact & billing details |
| `GET` | `/api/members` | Authenticated | List organization members & seat capacity |
| `POST` | `/api/members/accept` | Authenticated | Accept an invitation with an existing account |
| `POST` | `/api/members/invite` | `org_admin` | Invite a new member by email & role |
| `GET` | `/api/members/invitations` | `org_admin` | List pending invitations |
| `DELETE` | `/api/members/invitations/:id` | `org_admin` | Revoke a pending invitation |
| `PATCH` | `/api/members/:id/role` | `org_admin` | Change a member's role |
| `DELETE` | `/api/members/:id` | `org_admin` | Remove a member from the organization |
| `GET` | `/api/billing/current` | Authenticated | Current plan, subscription & recent payments (`org_admin`) |
| `POST` | `/api/billing/change-plan` | `org_admin` | Upgrade or switch subscription plan |
| `POST` | `/api/billing/confirm-change` | `org_admin` | Confirm pending Stripe plan-change checkout |
| `POST` | `/api/billing/cancel` | `org_admin` | Cancel subscription at period end |
| `POST` | `/api/billing/reactivate` | `org_admin` | Reactivate a pending-cancellation subscription |
| `POST` | `/api/billing/portal` | `org_admin` | Create a Stripe Billing Portal session URL |
| `GET` | `/api/transactions` | Authenticated | Filtered org transaction ledger & summary |
| `GET` | `/api/transactions/export` | Authenticated | Export filtered org transactions as CSV |
| `GET` | `/api/transactions/:id` | Authenticated | Get single transaction detail |

### Platform Admin & Webhooks
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/admin/organizations` | `platform_admin` | List, search, filter & paginate organizations |
| `GET` | `/api/admin/organizations/:id` | `platform_admin` | Full organization detail, subscription, members & payments |
| `PATCH` | `/api/admin/organizations/:id/status` | `platform_admin` | Suspend or reactivate an organization |
| `GET` | `/api/admin/revenue` | `platform_admin` | Gross/net revenue, 6-month series & per-plan breakdown |
| `GET` | `/api/admin/stats` | `platform_admin` | Platform-wide counts & status overview |
| `GET` | `/api/admin/transactions` | `platform_admin` | Search & filter transactions across all organizations |
| `POST` | `/api/webhooks/stripe` | Stripe | Handle Stripe webhook events with signature verification |

---

## Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | Local server port (default `5000`) |
| `NODE_ENV` | No | `development` or `production` |
| `FRONTEND_URL` | Yes | Primary frontend origin for CORS & Stripe/invite URLs (no trailing slash) |
| `CORS_ORIGINS` | No | Optional comma-separated extra allowed origins |
| `MONGO_URI` | Yes | MongoDB Atlas connection URI (replica set required for transactions) |
| `DB_NAME` | No | Database name (default `teamnest`) |
| `PAYMENT_GATEWAY_KEY` | Yes | Stripe secret key (`sk_test_...` / `sk_live_...`) |
| `STRIPE_WEBHOOK_SECRET` | Prod | Stripe webhook signing secret (`whsec_...`) |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Local | Path to Firebase service account JSON (default `serviceAccountKey.json`) |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Vercel | Raw or Base64-encoded Firebase service account JSON |
| `WEB_API_KEY` | Yes | Firebase Web API key (used for password verification on change) |
| `PLATFORM_ADMIN_EMAIL` | Seed | Email for seeded platform admin |
| `PLATFORM_ADMIN_PASSWORD` | Seed | Password for seeded platform admin |
| `SMTP_HOST` / `PORT` / `USER` / `PASS` | Prod | SMTP credentials for real email delivery |
| `MAIL_FROM` | No | Sender address (default `TeamNest <no-reply@teamnest.dev>`) |
| `TRUST_PROXY` | Auto | Auto-enabled on Vercel (`VERCEL=1`) for accurate rate limiting |

---

## Local Development & Testing

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env

# 3. Seed default plans (Free, Pro, Enterprise) and Platform Admin
npm run seed

# 4. Start development server
npm run dev
```

### Automated Test Suite
The test runner spins up a fresh local backend per suite and runs all 9 integration/security suites (`registration`, `webhook`, `billing`, `members`, `transactions`, `admin-org`, `account`, `email`, `security`):

```bash
npm test
```

> Note: The integration suites reset MongoDB collections during execution; run `npm run seed` afterward to restore default plans and the platform admin account.

---

## Deployment on Vercel

1. Import the repository into Vercel and deploy with `vercel.json` (routes all requests to `/api/index.js` with `maxDuration: 30`; `package.json` specifies `"engines": { "node": "22.x" }` required by `firebase-admin`).
2. Set all required environment variables in **Vercel → Project Settings → Environment Variables**, especially:
   - `FRONTEND_URL=https://team-nest-front.vercel.app`
   - `FIREBASE_SERVICE_ACCOUNT_JSON` (Base64-encoded or raw JSON contents of `serviceAccountKey.json`)
   - `MONGO_URI`, `DB_NAME`, `PAYMENT_GATEWAY_KEY`, `STRIPE_WEBHOOK_SECRET`, `WEB_API_KEY`, and SMTP credentials.
3. Configure your Stripe Webhook endpoint to point to `https://team-nest-server.vercel.app/api/webhooks/stripe`.
