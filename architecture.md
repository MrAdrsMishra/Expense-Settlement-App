# SettleMint — Smart Expense & Group Settlement Platform

A full-stack **MERN** application (MongoDB, Express.js, React.js, Node.js, ES6+ JavaScript) for managing shared group expenses, item-level splitting, unanimous payment approvals, automatic net balance calculations, and settlements.

Built to fulfill the **VellKO Media Pvt. Ltd. — MERN Stack Practical Technical Assessment** and specifications in [server/final.md](./server/final.md).

---

## Key Features

- **Unique Usernames & Authentication:** Global lowercase unique usernames (`3–30` chars `[a-z0-9_]`), unique emails, bcrypt password hashing, JWT authentication, and user search without exposing private credentials.
- **Group Management & Active/Settled Categories:** Role-based member management (`admin`/`member`, soft removal preserving historical ledger, members cannot leave or be removed while owing unpaid balances), server-side search, pagination (`page`, `limit`, max `50`), and backend-computed `Active` vs `Settled` status.
- **Item-Level Expense Splitting & Instant Payments:** Multiple line items per expense, each with independent participants and split method:
  - `equal`, `percentage` (exact sum 100%), `shares` (positive weights), `custom` (exact paise), and `assigned` (single participant).
  - Integer-paise calculations throughout (no floating-point currency drift) with deterministic largest-remainder rounding.
  - Optional instant payment capture during expense creation (for members or external payers paying a vendor or group member), or later via Record Payment.
  - Safe item editing and soft-voiding with automatic recalculation.
- **Payment Approval Workflow:** Payments start as `pending_approval`. Any required active participant's acceptance marks the payment `verified` (while a single decline while pending marks it `declined`). Concurrent approvals are protected by MongoDB transactions. Material expense edits invalidate pending approval rounds and bump `approvalVersion`.
- **Balances & Settlements:** Distinguishes vendor payments, member-to-member transfers, external payers, pending records, and completed/reversed settlements. Over-settlement is rejected, and completed groups transition to `Settled` automatically.
- **Responsive Minimal UI (`#03574D`):** Desktop sidebar navigation, mobile compact header and bottom navigation, 44px+ accessible touch targets, live split previews, and explicit loading/empty/error states.

---

## Repository Structure

```text
ExpenseSettlement/
├── client/                  # React + Vite frontend
│   ├── src/
│   │   ├── components/      # Layout shell & shared UI primitives
│   │   ├── features/        # auth, dashboard, groups, expenses, payments, approvals, profile
│   │   ├── hooks/           # Auth context hook
│   │   ├── services/        # REST API client
│   │   ├── styles/          # CSS tokens (#03574D palette) & responsive styles
│   │   └── utils/           # INR paise formatting & live split preview
│   └── package.json
├── server/                  # Express + Mongoose backend
│   ├── src/
│   │   ├── config/          # Environment & MongoDB connection (with optional memory replSet)
│   │   ├── controllers/     # Thin HTTP handlers
│   │   ├── middleware/      # Auth, Zod validation, rate limiting, error handling
│   │   ├── models/          # Mongoose schemas & indexes
│   │   ├── routes/          # /api/v1 REST routes
│   │   ├── services/        # Split engine, balance ledger, payment approvals, settlements
│   │   ├── utils/           # AppError, asyncHandler, response helpers
│   │   └── validators/      # Zod schemas
│   ├── tests/               # Vitest + Supertest + MongoMemoryReplSet suites
│   └── package.json
├── screenshots/             # Desktop & mobile UI screenshots
├── .env.example             # Environment variable template
├── package.json             # Root orchestration scripts
└── README.md
```

---

## Prerequisites

- **Node.js** `>= 20` (tested on `v24.11.1`)
- **npm** `>= 10`
- **Cloud MongoDB Atlas** (or any external MongoDB replica set URI, required for multi-document ACID transactions)

---

## Environment Configuration

Copy `server/.env.example` to `server/.env` and configure your cloud MongoDB URI:

```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/expense-manage-settelement-app
JWT_SECRET=change_this_to_a_long_random_secret_in_production
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=http://localhost:5173
REDIS_URL=redis://127.0.0.1:6379
CACHE_TTL_SECONDS=45
```

---

## Running with Docker & Docker Compose

Start **Redis 7**, **Express API** (connecting to your cloud `MONGODB_URI` in `server/.env`), and **React/Nginx client** with one command:

```bash
docker compose up --build
```

(Or pass `--env-file` before `up`: `docker compose --env-file server/.env up --build`.)

- **Frontend:** `http://localhost:8080`
- **Backend API & Health Check:** `http://localhost:5000/api/v1/health`
- **Redis:** persisted in the named `redis_data` Docker volume with automated health checks.

To stop and clean up containers (keeping volumes):

```bash
docker compose down
```

---

## Installation & Running Locally

### 1. Install dependencies

```bash
npm --prefix server install && npm --prefix client install
```

### 2. Run the Backend

Set `MONGODB_URI` in `server/.env` to your cloud MongoDB Atlas URI and start the server:

```bash
npm --prefix server run dev
```

The API server runs at `http://localhost:3000` (or the `PORT` configured in `server/.env`; health check: `GET /api/v1/health`).

### 3. Run the Frontend

In a second terminal:

```bash
npm --prefix client run dev
```

Open `http://localhost:5173` in your browser. Vite proxies `/api` requests to the backend port configured in `client/vite.config.js`.

---

## Running Tests & Production Build

Run backend financial, API, concurrency, caching, and Section 17 End-to-End acceptance tests plus frontend unit/component tests and production build:

```bash
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```

---

## Screenshots

Desktop and mobile screenshots of the completed application are stored in [`screenshots/`](./screenshots):
- `01-login.png` — Login screen
- `02-dashboard.png` — Desktop dashboard
- `03-groups-active.png` — My Groups (Active / Settled tabs, search, pagination)
- `04-group-details.png` — Group Details with expense search & status filter
- `05-balances-settlements.png` — Group Balances & Settlements
- `06-add-expense.png` — Add Expense item editor & instant payment capture
- `07-expense-details.png` — Expense Details with item shares & payment approval history
- `08-approvals.png` — Payment Approvals screen
- `09-mobile-dashboard.png` — Mobile responsive dashboard & bottom navigation

---

## REST API Overview (`/api/v1`)

| Module | Endpoints |
| --- | --- |
| Auth & Users | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `GET /users/search?q=` |
| Groups & Members | `POST /groups`, `GET /groups`, `GET /groups/summary`, `GET /groups/:groupId`, `PATCH /groups/:groupId`, `GET/POST /groups/:groupId/members`, `DELETE /groups/:groupId/members/:userId` |
| Expenses & Items | `POST /groups/:groupId/expenses`, `GET /groups/:groupId/expenses`, `GET/PATCH /expenses/:expenseId`, `POST /expenses/:expenseId/items`, `PATCH/DELETE /expenses/:expenseId/items/:itemId` |
| Payments & Approvals | `POST/GET /expenses/:expenseId/payments`, `GET /payments/pending-approvals`, `GET /payments/:paymentId/approvals`, `POST /payments/:paymentId/decision`, `POST /payments/:paymentId/cancel`, `POST /payments/:paymentId/reverse` |
| Balances & Summaries | `GET /groups/:groupId/balances`, `GET /groups/:groupId/summary`, `GET /users/me/balances`, `GET /users/me/expenses` |
| Settlements | `POST/GET /groups/:groupId/settlements`, `GET /settlements/:settlementId`, `POST /settlements/:settlementId/complete`, `POST /settlements/:settlementId/cancel`, `POST /settlements/:settlementId/reverse` |
