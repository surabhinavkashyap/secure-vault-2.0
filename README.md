# SecureVault 2.0

SecureVault is a password manager that encrypts vault entries in the browser with AES-256-GCM before they are stored by an Express API.

## Problem

Password managers have to store credentials somewhere. If the server can read titles, usernames, passwords, URLs, tags, or notes, a database leak exposes the vault itself. SecureVault keeps those fields encrypted on the client. The API stores ciphertext, initialization vectors, and authentication tags, plus account and session records needed to sign in.

## Features

- Client-side AES-256-GCM encryption with a PBKDF2-derived, memory-only vault key
- Account registration and login with bcrypt password hashing
- Revocable JWT sessions stored in MongoDB, including logout of the current session
- Owner-isolated vault CRUD so one account cannot read or delete another account's entries
- Rate limits on API traffic and on sign-in attempts
- Security Center for weak, reused, and aging passwords, scored only in the unlocked browser session
- Automatic inactivity lock and timed clipboard clearing
- Favorites, tags, websites, seven vault categories, grid/list views, and sorting
- Encrypted `.svault` backup export/import with duplicate detection
- Built-in password generator
- Keyboard shortcuts: `Ctrl/Cmd + K` or `/` to search, `N` for a new entry, `S` for Security Center
- Responsive interface, reduced-motion support, error states, and API health feedback

## Architecture

```text
Browser (React + Vite)
  ├─ Derives a vault key from the master password and email (PBKDF2)
  ├─ Encrypts/decrypts vault entries with AES-256-GCM
  └─ Sends only ciphertext, IV, tag, and schema version to the API

Express 5 API
  ├─ Authenticates with bcrypt and issues HS256 JWTs
  ├─ Persists users, revocable sessions, and encrypted vault records in MongoDB
  ├─ Enforces rate limits, CORS origin checks, and owner isolation
  └─ Serves the built frontend in production
```

Verified implementation details:

- Vault key derivation uses the Web Crypto PBKDF2 API with SHA-256, 310,000 iterations, and a salt derived from the normalized account email. The derived AES-GCM key is not extractable and stays in browser memory for the unlocked session. See `task-manager-frontend/src/crypto.js`.
- Each vault write encrypts title, username, password, URL, notes, category, tags, favorite flag, and password timestamp. The API validates base64 `encryptedData`, a 12-byte `iv`, and a 16-byte `tag`. See `task-manager-frontend/src/crypto.js` and `task-manager-api/app.js`.
- The API is Express 5. Master passwords are hashed with bcrypt (`bcryptjs`, cost factor 12) before storage. See `task-manager-api/package.json`, `task-manager-api/models/User.js`, and the register/login routes in `task-manager-api/app.js`.
- Successful login or registration creates an HS256 JWT and a MongoDB session document keyed by JWT ID (`jti`). Authenticated requests require both a valid token and a matching unexpired session. Logout deletes that session. See `task-manager-api/models/Session.js` and `task-manager-api/app.js`.
- Vault queries always include `ownerId` for the authenticated user. See the `/api/vault` routes in `task-manager-api/app.js`.
- In-memory rate limiting allows 300 API requests per IP per minute and 30 authentication attempts per IP per 15 minutes.

The master password is sent to the API for account authentication. Vault field encryption is separate: the API never receives plaintext vault titles, usernames, passwords, URLs, tags, or notes from the current frontend.

## Folder structure

```text
.
├── api/index.js                      # Vercel serverless entry for the root deployment
├── task-manager-api/
│   ├── api/index.js                  # Vercel serverless entry for the API project
│   ├── app.js                        # Express app, auth, vault routes, and startup checks
│   ├── db/mongoose.js                # Cached MongoDB connection helper
│   ├── models/                       # User, Session, and VaultEntry schemas
│   └── test/integration.js           # API integration tests
├── task-manager-frontend/
│   ├── src/crypto.js                 # PBKDF2 + AES-256-GCM helpers and backup format
│   ├── src/pages/                    # Auth and vault screens
│   ├── src/components/               # Vault UI, generator, Security Center, settings
│   └── src/api.js                    # Browser API client
├── test/frontend-crypto.integration.mjs
├── scripts/                          # Windows launch, stop, and auto-start helpers
├── .env.example                      # Placeholder values for required API variables
└── package.json                      # Workspace scripts, including `bun run check`
```

## Setup

Requirements:

- Node.js 20 or newer
- [Bun](https://bun.sh)
- A MongoDB database the API can reach, such as MongoDB Atlas

1. Clone the repository and install workspace dependencies:

```powershell
bun install
```

2. Copy the example environment file and fill in real values:

```powershell
copy .env.example .env
```

On macOS or Linux, use `cp .env.example .env`.

3. Set `MONGODB_URI` and `JWT_SECRET` in `.env`. The API loads `.env` from the repository root and from `task-manager-api/`. It exits at startup if either required variable is missing.

4. Start the app with one of the options below.

### Open the app without a terminal

Double-click **`Launch SecureVault.cmd`**. The launcher installs missing project packages, builds the interface, starts the local API in the background, and opens `http://127.0.0.1:5001`. Running it again opens the already-running app. The API still needs `MONGODB_URI` and `JWT_SECRET` in the environment or a local `.env` file.

Double-click **`Stop SecureVault.cmd`** to stop the background service.

Auto-start is enabled with **`Enable SecureVault Auto Start.cmd`**. After that, Windows starts the backend silently whenever you sign in, without opening the browser or a terminal. Use **`Disable SecureVault Auto Start.cmd`** to turn this behavior off.

In VS Code, `Terminal → Run Task → SecureVault: Open application` does the same thing as the launcher.

### Development

One command starts both the API (`5001`) and Vite (`5173`):

```powershell
bun install
bun run dev
```

Vite proxies `/api` to `http://127.0.0.1:5001`. Leave `VITE_API_URL` blank unless the API is hosted on a different origin.

Production-style local start:

```powershell
bun run start
```

That builds the frontend and serves it from the API on port `5001`.

## Environment variables

| Variable | Required | Used by | Purpose |
| --- | --- | --- | --- |
| `MONGODB_URI` | Yes | API | MongoDB connection string. The process refuses to start without it. |
| `JWT_SECRET` | Yes | API | Secret used to sign and verify session JWTs. The process refuses to start without it. |
| `PORT` | No | API | Listen port. Defaults to `5001`. |
| `HOST` | No | API | Listen host. Defaults to `127.0.0.1`. |
| `ALLOWED_ORIGINS` | No | API | Comma-separated extra browser origins allowed by CORS. Localhost and `https://*.vercel.app` are already allowed. |
| `VITE_API_URL` | No | Frontend | API origin when the UI is hosted separately. Leave blank for same-origin requests. |

Placeholder values are in `.env.example` and `task-manager-frontend/.env.example`. `.env` files are gitignored.

## API endpoints

All routes below are defined in `task-manager-api/app.js`. Authenticated routes expect `Authorization: Bearer <token>`.

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | No | Returns `{ status: "ok", service: "SecureVault API", storage: "mongodb-atlas" }`. Does not open a database connection. |
| `POST` | `/api/auth/register` | No | Creates an account from `username`, `email`, and `masterPassword`. Returns the public user and a session token. |
| `POST` | `/api/auth/login` | No | Signs in with `email` and `masterPassword`. Returns the public user and a session token. |
| `GET` | `/api/auth/me` | Yes | Returns the current user. |
| `POST` | `/api/auth/logout` | Yes | Revokes the current session. |
| `POST` | `/api/auth/logout-all` | Yes | Revokes every session for the current user. |
| `DELETE` | `/api/auth/me` | Yes | Deletes the current user, that user's sessions, and that user's vault entries. |
| `GET` | `/api/vault` | Yes | Lists the current user's encrypted vault entries. |
| `POST` | `/api/vault` | Yes | Stores a new encrypted entry (`encryptedData`, `iv`, `tag`, optional `schemaVersion`). |
| `PUT` | `/api/vault/:id` | Yes | Replaces an encrypted entry owned by the current user. |
| `DELETE` | `/api/vault/:id` | Yes | Deletes an encrypted entry owned by the current user. |

The current frontend uses register, login, logout, health, and the vault CRUD routes. Session lookup, logout-all, and account deletion are implemented on the API.

## Tests

Run lint, the frontend production build, API integration tests, and the browser crypto round-trip test:

```powershell
bun run check
```

Individual commands:

```powershell
bun run lint
bun run build
bun run test
```

`bun run test` runs `task-manager-api/test/integration.js` and `test/frontend-crypto.integration.mjs`. Both integration tests need `MONGODB_URI`. If it is unset, they skip instead of contacting a database. They create a temporary database name, pass a generated JWT secret into the app, and drop the test database afterward.

## Security model

- Vault confidentiality depends on the master password and on client-side AES-256-GCM. Losing the master password means losing access to encrypted entries.
- The vault key is derived in the browser and kept in memory. Locking the vault drops that in-memory session.
- The API stores bcrypt hashes of master passwords, JWT session records, and encrypted vault payloads.
- JWTs are bound to server-side sessions, so logout invalidates the token even if it has not expired.
- A user can hold at most 10 active sessions. Older sessions are removed on login.
- Vault reads and writes are scoped to the authenticated owner.
- Security headers include `X-Content-Type-Options`, `X-Frame-Options`, a restrictive Content-Security-Policy for API responses, and CORS origin checks.
- This is a development architecture, not an independently audited commercial password manager. Back up encrypted `.svault` exports. Treat any previously committed database URI or JWT secret as compromised and rotate those credentials.

The public deployment associated with this repository currently returns HTTP 500, so this README does not present a live demo.

## Future improvements

- Share rate-limit state across serverless instances instead of keeping counters in process memory.
- Surface the existing logout-all and account-deletion API routes in the UI.
- Add automated tests that run against an ephemeral MongoDB in CI without skipping.
- Complete an independent security review before treating this as a production password manager.
