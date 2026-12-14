# Udhari Khata Super Admin

Separate control panel for reviewing registered companies, login activity, and subscription status.

## Setup

1. Configure a unique, strong `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD`, and separate `SUPER_ADMIN_JWT_SECRET` (at least 32 characters) in `server/.env`. Rotate any credentials that have been shared.
2. Configure `MONGODB_URI` and set `ADMIN_PORTAL_URL=http://localhost:5174` in `server/.env`.
3. Start the API from `server/` with `npm run dev`.
4. Copy `.env.example` to `.env` and set `VITE_API_URL=http://localhost:3000`.
5. From `admin-portal/`, run `npm install` once, then `npm run dev`.
6. Open `http://localhost:5174` and sign in with the Super Admin credentials from `server/.env`.

## Company operations

- Add a company for an existing registered owner. The owner must already have an active Owner membership; this does not create a new login or password.
- Suspend or reactivate account access. Suspended and archived companies are blocked by the API, including for previously issued user tokens.
- Archive and restore companies without deleting business records. The restore action returns the company to its pre-archive access status.
- Company creation, account access changes, archiving, restoration, and subscription edits are recorded in Activity history with the admin, time, and reason where applicable.
- Company activity is based on the latest successful sign-in: active activity means a member signed in within the last 60 days.
- Admins can configure named subscription plans, prices, durations, and features in **Plan catalog**. Shop owners can activate an available plan from **Plans & billing** in the business app; enrollment immediately activates the plan, marks paid plans as unpaid and free plans as not requiring payment, until checkout is integrated. Admins can still manually update payment status.

## Team directory

- **Users** lists registered members for a selected company. Super Admins can add existing platform accounts to a company, update membership roles, departments, and permissions, and deactivate or reactivate access.
- Membership changes are stored in the API and recorded in Activity history. Deactivation removes access to that company but does not delete the user's account or memberships in other companies.
- Member permissions correspond to the existing shop access controls: customers, transactions, inventory, reports, and settings. A company must always retain at least one active Owner.
- These permissions are enforced by the API and business app: unavailable sections disappear from navigation, direct links show an access-denied message, and protected API requests are rejected. Parties needs customer and inventory access; billing and cashbook need transactions, customers, and inventory access.
- The signed-in member's role and permissions apply only to the currently selected company. The business app refreshes membership changes when it regains focus; reload it or switch away from and back to the company to apply changes immediately. Settings and Plans & billing remain Owner-only and require the settings permission.
