# SettleMint — Smart Expense & Group Settlement Platform

A full-stack MERN application for shared group expenses, item-level splitting, payment approvals, balance tracking, and settlements.

## Prerequisites

- **Node.js** `>= 20` and **npm** `>= 10`
- **Cloud MongoDB Atlas** URI (replica set required for transactions)
- **Docker** (optional, for running with Docker Compose + Redis)

## Environment Setup

Copy `server/.env.example` to `server/.env` and fill in your values:

```env
NODE_ENV=development
PORT=3000
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster>.mongodb.net/expense-manage-settelement-app
JWT_SECRET=change_this_to_a_long_random_secret_in_production
JWT_EXPIRES_IN=7d
CLIENT_ORIGIN=http://localhost:8080,http://localhost:5173
REDIS_URL=redis://127.0.0.1:6379
CACHE_TTL_SECONDS=45
```

## Option 1: Run with Docker Compose

Ensure `server/.env` has your `MONGODB_URI`, then run:

```bash
docker compose up --build
```

- **Frontend:** `http://localhost:8080`
- **Backend API:** `http://localhost:5000/api/v1/health`

To stop containers:

```bash
docker compose down
```

## Option 2: Run Locally

### 1. Install Dependencies

```bash
npm --prefix server install
npm --prefix client install
```

### 2. Start the Backend

```bash
npm --prefix server run dev
```

### 3. Start the Frontend

In a second terminal:

```bash
npm --prefix client run dev
```

Open `http://localhost:5173` in your browser. (Vite proxies `/api` requests to the backend port configured in `client/vite.config.js`.)

## Demo / Evaluator Accounts

The following pre-seeded accounts can be used immediately to log in and test multi-member expense splitting, approvals, and settlements:

| Username | Email | Password | Role / Sample Data |
| --- | --- | --- | --- |
| `alex` | `alex@example.com` | `Password123!` | Admin of `Weekend Trip` (Active) & `Office Lunch` (Settled) |
| `rahul` | `rahul@example.com` | `Password123!` | Member of `Weekend Trip` & `Office Lunch`, has pending approval |
| `sam` | `sam@example.com` | `Password123!` | Member of `Weekend Trip`, has pending approval |
| `mr_adrs` | `adrshmishra018@gmail.com` | `Mishra018!` | Admin of `night out nasta` (Active) & `snacks` (not settled) |

## Running Tests & Production Build

```bash
npm --prefix server test
npm --prefix client test
npm --prefix client run build
```
