# KhetiBadi

KhetiBadi tracks farm membership, chunk plantations, expected yield, and daily fertilizer use. Farm roles are contextual: an account can own one farm, lead another, and later work on a third.

## Requirements

- Node.js 24.15 or newer
- npm
- PostgreSQL (the app is configured for Aiven with verified TLS)

## Local setup

From the repository root:

```powershell
npm install
Copy-Item backend\.env.example backend\.env
```

Set `DATABASE_URL` and `DATABASE_CA_CERT_PATH` in `backend\.env`. The backend requires a CA bundle and verifies PostgreSQL TLS certificates; it never disables certificate verification. Set `CORS_ORIGINS` to a comma-separated list of trusted frontend origins.

Set `JWT_SECRET` in `backend\.env` to a cryptographically random value of at least 32 bytes. For example, generate one with Node:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

The API issues short-lived `HS256` Bearer tokens after email/mobile and password login. Passwords are bcrypt-hashed. Never commit `.env` or share `JWT_SECRET`. The API does not trust `x-user-id`.

Run the migration runner once the database settings are present:

```powershell
npm --workspace=backend run migrate
```

Migrations are tracked in `schema_migrations` and run transactionally. Migration `003_contextual_farm_roles.sql` preserves existing farm data, maps existing worker assignments to `WORKER` memberships, adds invitations and plantations, and renames the daily-entry and chunk-code columns. Existing accounts are not automatically given passwords; accounts without a password hash need a separately verified account recovery process.

Start the backend and frontend in separate terminals:

```powershell
npm run dev:backend
npm run dev:frontend
```

In development, the frontend defaults to `http://localhost:4000/graphql`. The GraphQL endpoint interceptor reads the environment configuration and supports the sign-in screen's **Advanced: backend address** override. Frontend authentication has not yet been updated to use the new `registerAccount` and `login` mutations; this backend change intentionally does not modify frontend code. Browser API errors show a connection hint; ensure the backend is running and its CORS allowlist includes the frontend origin. Production builds use the LAN API URL in `frontend/src/environments/environment.production.ts`; update its IP whenever the development machine's Wi-Fi address changes.

## Frontend organization

Angular routes are declared in `frontend/src/app/app.routes.ts`. Feature code is grouped with its own service and model files:

- `features/auth/login`
- `features/dashboard`
- `features/farm-setup`
- `features/daily-entry`
- `features/reports`

Shared authentication, GraphQL transport, interceptors, and route guards live under `core/`. Reusable domain models, dialogs, directives, pipes, and utilities live under `shared/`. Development and production GraphQL defaults are in `frontend/src/environments/`.

The Fastify entry point is `backend/src/server.js`. Environment and TLS database configuration live in `backend/src/config/`; JWT context and contextual farm-role guards are in `backend/src/authorization/`. GraphQL schemas and resolvers are split by domain under `backend/src/graphql/`, and versioned SQL migrations are under `backend/src/migrations/`.

## Backend flow and authorization

- Register with `registerAccount`, then create one or more farms using `createFarm`.
- Owners invite farm leaders with `inviteFarmMember`. Invitations are available in-app through `myFarmInvitations`; acceptance requires a signed-in account with the invited email and the one-time token returned by the invitation mutation.
- Owners and leaders manage chunks, plantations, and fertilizers. Farm members can log daily fertilizer entries and read reports.
- `getFarmReport` returns both plantation summaries and date-filtered fertilizer entries.
- Email delivery is not configured. Until an email provider is added, the owner must securely share the one-time invitation token with the invitee.

## First use

1. Apply migrations with `npm --workspace=backend run migrate`.
2. Register using `registerAccount` and sign in using `login`.
3. Create farms, invite leaders, and have invitees accept from `myFarmInvitations`.
4. Leaders add chunks, plantations, and fertilizers; farm members log fertilizer usage and retrieve reports.

## Android build

For local Wi-Fi testing, connect the phone and development machine to the same network. The backend listens on all interfaces at port `4000` by default, and `GET http://<DEVELOPMENT_MACHINE_LAN_IP>:4000/health` should return `{"status":"ok"}`. Allow inbound TCP port 4000 through the development machine's firewall if needed. Set `graphqlApiUrl` in `frontend/src/environments/environment.production.ts` to `http://<DEVELOPMENT_MACHINE_LAN_IP>:4000/graphql` before building. Capacitor and Android are configured to allow cleartext HTTP for this local testing setup; do not use that HTTP endpoint on an untrusted network.

With a JDK and Android SDK installed, build the debug APK from the repository root in PowerShell:

```powershell
Set-Location frontend
npx ng build --configuration production
npx cap sync android
Set-Location android
.\gradlew.bat assembleDebug
```

The APK is written to `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Excel/PDF export supports browser downloads or file sharing; Android uses Capacitor Filesystem and Share.

## Validation

```powershell
npm --workspace=frontend test -- --watch=false
npm --workspace=frontend run build
npm --workspace=backend test
node --check backend\src\server.js
```
