# OficioMotor API Function

Node.js 22 Appwrite Function for the Ofício do Motor backend.

## Current routes

- GET /health — minimal liveness response; no account or workshop data.
- Public quote lookup and response are hosted by the separate OficioMotor Public Quote Function (ID 6b1606ad001a04e06e14), not by this authenticated API.
- GET /session — requires a valid Appwrite user JWT, loads the user's workshop row, and validates the corresponding Team membership before returning the profile.
- POST /onboarding/workshop — requires a valid user JWT; creates the Team, owner membership, workshop, owner row, and trial identity hashes using a TablesDB transaction.
- POST /workshop/join — requires a valid user JWT and an active invitation code; creates a mechanic Team membership and its workshop user row.
- POST /workshop/invite/rotate — requires a valid owner membership; replaces the old invitation code with a new random code.
- Authenticated CRUD routes for clients, motorcycles, services, parts, orders/items, reminders, finance and workshop settings.
- Operations routes for owner-managed employee assignment, assignment history, OS observations, inventory adjustments and stock ledger.
- Employee routes for managed account creation, credential reset and first-password change.
- Billing routes for Asaas PIX QR creation, payment history, plan pricing, and scheduled cancellation. Payment activation is performed only by the separately protected Asaas webhook.
- Administrative routes require a confirmed membership in the configured APPWRITE_ADMIN_TEAM_ID team.
- GET /admin/billing-reminders/preview — admin-only, read-only preview of the billing reminder queue (eligible workshops today, suggested text, dedupe key). Sends nothing.
- POST /admin/billing-reminders/dispatch — always refused in this version (409): BILLING_REMINDERS_SEND_ENABLED is off by default and, even if set to "true", no sending provider or dedupe table is configured in this Function. See BILLING_REMINDERS.md.
- Support routes for feature flags, billing notifications and improvement requests.
- Private photo and logo routes use Google Drive; upload is resumable for OS photos, while logo files are stored privately and served through an authenticated proxy. These routes require the additional Appwrite columns and secret Google Drive variables described in GOOGLE_DRIVE_SETUP.md.

All tables remain private with Row Security enabled. The function uses Appwrite's short-lived injected key only for server-side row operations. A user's JWT is used for the Account and Team operations that act on that signed-in user.

## Runtime and build

- Runtime: Node.js 22
- Entrypoint: index.js
- Build command: npm install
- Dependency: node-appwrite 32.6.0

## Required Function ephemeral scopes

- rows.read
- rows.write
- teams.read
- teams.write
- users.read
- users.write

Team creation, membership listing, and membership inspection for the owner use the caller's user JWT. Adding a mechanic by an authenticated invitation code uses the function key's teams.write scope after server-side validation.

## Required Appwrite environment variables

Injected by Appwrite:
- APPWRITE_FUNCTION_API_ENDPOINT
- APPWRITE_FUNCTION_PROJECT_ID

Never put a permanent Appwrite API key or Google credential in source code. Google OAuth credentials are permitted only as secret Appwrite Function variables, written by the setup script.

## Execution security

- Function execution permission is users (authenticated Appwrite accounts only). Do not grant Any.
- Every route validates x-appwrite-user-jwt with Account.get() before accessing workshop data. The verified user must also have a matching, confirmed Team membership and the correct owner/mechanic role.
- Unknown paths return 404 before private row access.
- Team creation, onboarding, workshop membership, and row operations are authorized server-side. The client cannot choose an arbitrary oficina_id.
- Public quote calls are handled by the separate OficioMotor Public Quote Function. That function has Any execute access but contains only /health and token-based quote lookup/response; this API remains private.
- Tables retain Row Security and empty direct permissions. Do not grant direct browser access to TablesDB.
- Authenticated frontend calls use the Appwrite Client SDK, which supplies the signed-in user's JWT.

The private API is not changed by the GitHub Pages frontend deployment; no site publish was performed.

## Tests

Run npm test from this folder. Tests use Node's built-in test runner and do not connect to Appwrite.
