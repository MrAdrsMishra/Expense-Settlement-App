# Smart Expense & Group Settlement Platform
## Final Implementation Specification — VellKO Media MERN Practical Assessment

**Version:** 3.0  
**Assessment:** VellKO Media Pvt. Ltd. — MERN Stack Practical Technical Assessment  
**Stack:** MongoDB, Express.js, React.js, Node.js, JavaScript (ES6+)  
**Primary UI color:** `#03574D`  
**Target:** Responsive web application for desktop and mobile

---

# 1. Purpose and Scope

Build a complete working application that allows individuals to manage shared expenses within groups, track contributions, calculate individual balances, and manage pending payments and settlements.

This document combines:
1. Every mandatory requirement stated in the VellKO assignment.
2. The user's agreed product requirements: unique usernames, Active/Settled group categories with pagination, item-level participants and splitting, unanimous payment approval, and a minimal responsive interface.

Do not implement unnecessary complexity before the core assignment works. Redis and Docker are optional bonus features, not prerequisites for the first working release.

# 2. VellKO Assignment Requirements Checklist

The implementation must satisfy every item below.

## Mandatory functional requirements

- [ ] Users can create and manage groups.
- [ ] Users can add, manage, and organize group members.
- [ ] Users can add, view, edit, and delete individual expenses.
- [ ] The application records who paid for each expense.
- [ ] The application records who participated in each expense/item.
- [ ] The application supports different expense-sharing methods.
- [ ] Individual balances are calculated automatically.
- [ ] Pending payments and settlements can be tracked.
- [ ] Users can view group-wise expense summaries.
- [ ] Users can view individual expense and balance summaries.
- [ ] Editing or deleting records recalculates affected balances correctly.

## Technology requirements

Use the MERN stack:
- MongoDB
- Express.js
- React.js
- Node.js
- JavaScript ES6+

Additional libraries are permitted. Use JavaScript throughout the application. JSDoc may be used for type documentation; do not require TypeScript.

## Submission requirements

- [ ] Complete source code.
- [ ] GitHub repository link.
- [ ] README with setup and execution instructions.
- [ ] Screenshots of the completed application.
- [ ] Working deployment or clear local execution instructions.

# 3. Additional Agreed Product Requirements

These are included in addition to the assignment's mandatory requirements:

1. Every user has a globally unique username.
2. Users can browse their groups in **Active** and **Settled** categories.
3. Group listing supports server-side pagination and search.
4. An expense contains multiple line items.
5. Each item can have its own selected participants and split method.
6. Payment records require acceptance from every participating member before becoming verified.
7. The frontend uses a minimal design with `#03574D` as its primary color.
8. The application must be responsive on mobile and desktop.

# 4. Architecture

Use a modular MERN application.

```text
React application
      |
      | REST API (JSON)
      v
Express application
      |
      +-- Authentication and authorization
      +-- User and group modules
      +-- Expense and item modules
      +-- Payment and approval modules
      +-- Balance and summary modules
      +-- Settlement module
      |
      v
MongoDB
```

Keep controllers thin. Put business rules and financial calculations in service modules. Validate all incoming data on the server.

Suggested repository structure:

```text
project/
├── client/
│   ├── src/
│   │   ├── components/
│   │   ├── features/
│   │   │   ├── auth/
│   │   │   ├── dashboard/
│   │   │   ├── groups/
│   │   │   ├── expenses/
│   │   │   ├── payments/
│   │   │   └── settlements/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── styles/
│   │   └── App.jsx
│   └── package.json
├── server/
│   ├── src/
│   │   ├── config/
│   │   ├── middleware/
│   │   ├── models/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── validators/
│   │   ├── utils/
│   │   └── app.js
│   └── package.json
├── screenshots/
├── README.md
└── .env.example
```

# 5. Core Data Models

Use Mongoose models. Store money as integer paise, never JavaScript floating-point rupees. For example, ₹125.50 is stored as `12550`.

## 5.1 User

```js
{
  username: String,       // required, globally unique, lowercase
  email: String,          // required, unique
  passwordHash: String,   // required
  displayName: String,
  avatarUrl: String,
  createdAt: Date,
  updatedAt: Date
}
```

Username rules:
- 3–30 characters.
- Letters, numbers, and underscores only.
- Normalize to lowercase before saving.
- Enforce uniqueness with a MongoDB unique index.
- Show username in member and participant selection interfaces.
- Do not expose password hashes.

## 5.2 Group

```js
{
  name: String,
  description: String,
  createdBy: ObjectId,    // User
  currency: "INR",
  createdAt: Date,
  updatedAt: Date
}
```

## 5.3 GroupMember

```js
{
  groupId: ObjectId,
  userId: ObjectId,
  role: "admin" | "member",
  status: "active" | "removed",
  joinedAt: Date,
  removedAt: Date
}
```

Create a unique compound index on `{ groupId, userId }`.

Only active group members may be selected for new expense items. Do not remove a member in a way that silently erases their financial history.

## 5.4 Expense

An expense represents the overall bill or transaction.

```js
{
  groupId: ObjectId,
  title: String,
  description: String,
  createdBy: ObjectId,
  currency: "INR",
  subtotal: Number,          // paise
  adjustmentTotal: Number,   // signed paise
  totalAmount: Number,       // paise
  adjustments: [{
    type: "tax" | "discount" | "service_charge",
    calculationType: "fixed" | "percentage",
    value: Number,
    amount: Number,
    allocationMode: "proportional" | "equal" | "custom"
  }],
  status: "active" | "voided",
  createdAt: Date,
  updatedAt: Date
}
```

The backend calculates totals. Never trust totals submitted by the browser.

## 5.5 ExpenseItem

Each expense contains one or more items. Participants and split configuration belong to the item, not just the parent expense.

```js
{
  expenseId: ObjectId,
  groupId: ObjectId,
  name: String,
  quantity: Number,
  unitPrice: Number,       // paise
  baseAmount: Number,      // quantity * unitPrice
  splitType: "equal" | "percentage" | "shares" | "custom" | "assigned",
  participants: [{
    userId: ObjectId,
    value: Number
  }],
  status: "active" | "voided",
  createdAt: Date,
  updatedAt: Date
}
```

Supported split methods:

- **Equal:** divide the item amount equally among selected participants.
- **Percentage:** participant percentages must total 100.
- **Shares:** divide proportionally using participant share weights.
- **Custom:** specify each participant's exact amount; amounts must add up to the item amount.
- **Assigned:** allocate the entire item to exactly one participant.

Use only the split method needed for the particular item. Different items in the same expense may use different methods.

Validation:
- At least one participant per active item.
- No duplicate participant IDs within an item.
- Every participant must be an active member of the group.
- Percentage values must total exactly 100.
- Shares must be positive.
- Custom amounts must total the item amount.
- Assigned split must contain exactly one participant.

For equal, percentage, and shares splits, distribute rounding remainders deterministically so the final allocations always equal the exact item amount in paise.

## 5.6 ExpenseShare

Store calculated liabilities per item and participant.

```js
{
  expenseId: ObjectId,
  expenseItemId: ObjectId,
  groupId: ObjectId,
  userId: ObjectId,
  baseShare: Number,       // paise
  adjustmentShare: Number, // signed paise
  finalShare: Number       // paise
}
```

Create a unique compound index on `{ expenseItemId, userId }`.

The total of all active item shares, including allocated adjustments, must equal the expense total.

## 5.7 ExpensePayment

A payment records who funded an expense and where the money was paid.

```js
{
  expenseId: ObjectId,
  groupId: ObjectId,
  payerType: "user" | "external",
  paidBy: ObjectId,        // User; required for payerType=user
  externalPayer: {
    name: String,
    reference: String
  },
  paidTo: {
    type: "vendor" | "group_member",
    vendorName: String,
    memberId: ObjectId
  },
  amount: Number,          // paise
  status: "pending_approval" | "verified" |
          "declined" | "cancelled" | "reversed",
  createdBy: ObjectId,
  verifiedAt: Date,
  createdAt: Date,
  updatedAt: Date
}
```

Use conditional validation:
- For a user payer, `paidBy` is required.
- For an external payer, external payer details are required.
- For a vendor recipient, `vendorName` is required.
- For a group-member recipient, `memberId` is required and must identify a group member.

An expense may have multiple payment records from different payers. Validate that verified funding does not exceed the permitted expense total.

## 5.8 PaymentApproval

This collection records each required participant's decision on a payment.

```js
{
  paymentId: ObjectId,
  expenseId: ObjectId,
  groupId: ObjectId,
  userId: ObjectId,
  decision: "pending" | "accepted" | "declined",
  approvalVersion: Number,
  decidedAt: Date,
  createdAt: Date,
  updatedAt: Date
}
```

Create a unique compound index on `{ paymentId, approvalVersion, userId }`.

## 5.9 Settlement

```js
{
  groupId: ObjectId,
  paidBy: {
    type: "user" | "external",
    userId: ObjectId,
    externalName: String
  },
  paidTo: ObjectId, // group member receiving the settlement
  amount: Number,   // paise
  allocations: [{
    memberId: ObjectId,
    amount: Number
  }],
  status: "pending" | "completed" | "rejected" |
          "cancelled" | "reversed",
  createdBy: ObjectId,
  completedAt: Date,
  createdAt: Date,
  updatedAt: Date
}
```

Settlement allocations identify whose liability is being cleared. The allocation sum must equal the completed settlement amount.

# 6. Expense and Split Calculation Rules

For each item:

```text
item base amount = quantity * unit price
```

Calculate each participant's base share using the item's selected split method.

Allocate tax, discount, and service charge across items using the configured allocation mode. Then allocate each item's adjustment amount among that item's participants using the same deterministic rounding approach.

Required invariants:

```text
sum(item base shares) = item base amount
sum(item final shares) = adjusted item amount
sum(all active item final shares) = expense total
```

A discount reduces the amount owed. Tax and service charge increase it.

For percentage adjustments, calculate against the active item subtotal unless the product explicitly specifies another calculation base. Do not compound adjustments implicitly.

# 7. Payment Approval Workflow

A payment record starts as `pending_approval`.

Required approvers are the unique active participants across all active items in the associated expense. Each required participant gets one approval record for that payment version.

Rules:
1. Every required participant must accept.
2. One decline makes the payment `declined`.
3. The payment becomes `verified` only when all required participants have accepted.
4. The creator or payer does not receive automatic approval.
5. A nonparticipant cannot approve.
6. Users cannot submit a decision on behalf of another user.
7. Repeated identical decisions are idempotent.
8. Pending and declined payments do not count as verified funding.
9. A verified payment cannot be edited in place. Use a reversal or a new payment record to correct it.

When material expense details change while a payment is pending, invalidate the old approval round and create a new approval version with a fresh required-approver snapshot. Do not reuse old approvals.

Perform the decision update and final verification check atomically using a MongoDB transaction. Prevent concurrent approvals from applying the verification effect more than once.

# 8. Balance and Settlement Logic

Use integer paise for every calculation.

At a high level:

```text
member net balance =
  verified funding credited to the member
  - confirmed expense shares owed by the member
  + completed settlement liabilities cleared for the member
  - completed settlement amounts received by the member
```

The accounting service must distinguish:
- Money paid to a vendor.
- Money paid to a group member.
- External people paying on behalf of members.
- Settlements that clear liabilities.
- Pending, declined, cancelled, or reversed records.

Do not count an internal transfer as new vendor funding. Do not clear the same liability twice.

A positive balance means the member is owed money. A negative balance means the member owes money.

For a closed internal group ledger, member net balances should sum to zero. If external funding creates an external receivable or obligation, represent it explicitly rather than forcing an incorrect internal balance.

Show pending amounts separately from confirmed balances.

## Example

Three members share a dinner:

```text
Pizza: ₹600 — Alex, Rahul, Sam — Equal
Coffee: ₹200 — Alex, Rahul — Equal
Dessert: ₹150 — Sam — Assigned
```

Expected shares:

```text
Alex:  ₹300
Rahul: ₹300
Sam:   ₹350
Total: ₹950
```

Alex records a ₹950 vendor payment. It remains pending until Alex, Rahul, and Sam have all accepted. Once verified, the confirmed balances are:

```text
Alex:  +₹650
Rahul: -₹300
Sam:   -₹350
```

After Rahul pays Alex ₹300 and Sam pays Alex ₹350, all balances are zero.

# 9. Group Categories and Pagination

Users must see their groups in two categories:

- **Active**
- **Settled**

A group is Settled only when:
- Every member's confirmed net balance is zero.
- No payment approval is pending.
- No settlement is pending.
- No unresolved correction or refund remains.

A group with no financial activity is Active by default.

The status is computed by the backend. Do not trust a client-supplied status or a manually toggled `isSettled` flag. New financial activity moves a previously settled group back to Active.

### API

```http
GET /api/v1/groups?status=active&page=1&limit=10&search=trip
GET /api/v1/groups?status=settled&page=1&limit=10
GET /api/v1/groups/summary
```

Use server-side filtering and pagination. Default page is 1, default limit is 10, maximum limit is 50. Use stable sorting, such as `updatedAt` followed by `_id`.

Example response:

```json
{
  "success": true,
  "data": {
    "groups": [
      {
        "id": "group_id",
        "name": "Weekend Trip",
        "status": "active",
        "memberCount": 4,
        "myBalance": -12500,
        "pendingApprovalCount": 1
      }
    ],
    "pagination": {
      "page": 1,
      "limit": 10,
      "totalItems": 24,
      "totalPages": 3,
      "hasNextPage": true,
      "hasPreviousPage": false
    }
  }
}
```

# 10. REST API Contract

Prefix all routes with `/api/v1`.

## Authentication and users

```text
POST   /auth/register
POST   /auth/login
GET    /auth/me
GET    /users/search?q=username
```

Registration accepts username, email, password, and optional display name. Login accepts username or email plus password.

## Groups and members

```text
POST   /groups
GET    /groups
GET    /groups/summary
GET    /groups/:groupId
PATCH  /groups/:groupId
GET    /groups/:groupId/members
POST   /groups/:groupId/members
DELETE /groups/:groupId/members/:userId
```

## Expenses and items

```text
POST   /groups/:groupId/expenses
GET    /groups/:groupId/expenses?page=1&limit=10
GET    /expenses/:expenseId
PATCH  /expenses/:expenseId
POST   /expenses/:expenseId/items
PATCH  /expenses/:expenseId/items/:itemId
DELETE /expenses/:expenseId/items/:itemId
```

Deleting an item means soft-voiding it and recalculating the expense. Preserve history. Do not silently rewrite completed settlements or verified payments; use compensating records where required.

## Payments and approvals

```text
POST   /expenses/:expenseId/payments
GET    /expenses/:expenseId/payments
GET    /payments/pending-approvals?page=1&limit=10
GET    /payments/:paymentId/approvals
POST   /payments/:paymentId/decision
```

Decision body:

```json
{ "decision": "accept" }
```

or:

```json
{ "decision": "decline" }
```

Derive the deciding user from authentication, never from a user ID supplied in the body.

## Balances and summaries

```text
GET /groups/:groupId/balances
GET /groups/:groupId/summary
GET /users/me/balances
GET /users/me/expenses?page=1&limit=10
```

## Settlements

```text
POST /groups/:groupId/settlements
GET  /groups/:groupId/settlements?page=1&limit=10
GET  /settlements/:settlementId
POST /settlements/:settlementId/complete
POST /settlements/:settlementId/cancel
```

Paginate expense history, payment history, approvals, settlements, and group lists on the server.

## Response format

Success:

```json
{
  "success": true,
  "data": {}
}
```

Error:

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request",
    "details": []
  }
}
```

Use appropriate HTTP status codes: 200, 201, 400, 401, 403, 404, 409, 422, and 500. Never expose stack traces in production.

# 11. Frontend Requirements

## Design direction

Keep the interface minimal, clear, and professional. Avoid unnecessary gradients, decorative cards, and crowded dashboards.

```css
:root {
  --primary: #03574D;
  --primary-hover: #02483F;
  --primary-soft: #E8F3F0;
  --background: #F8FAF9;
  --surface: #FFFFFF;
  --text: #172B27;
  --muted: #667773;
  --border: #E2E9E6;
  --success: #16805D;
  --warning: #B7791F;
  --danger: #C43D3D;
}
```

Use the primary color for key actions, selected navigation, and active states. Use neutral backgrounds for most surfaces.

## Responsive behaviour

- Mobile: single-column content, compact header, bottom navigation or compact menu, full-width primary actions.
- Tablet: flexible two-column layouts where space permits.
- Desktop: sidebar navigation and spacious content area.
- Avoid horizontal scrolling for core tasks.
- Use accessible labels, visible focus states, and touch targets of approximately 44px or larger.

## Required screens

1. Register and login.
2. Dashboard with amounts owed, amounts to pay, group counts, and pending approvals.
3. My Groups with Active and Settled tabs, search, pagination, and create-group action.
4. Group details with members, expenses, balances, and settlements.
5. Add Expense with dynamic items, item-specific participant selection, split method, and calculated preview.
6. Expense details with item shares and payment history.
7. Pending payment approvals with Accept and Decline actions and approval progress.
8. Settlement creation and settlement history.
9. Profile showing username and account details.

## Item editor

For each item, display:
- Item name, quantity, and unit price.
- Participants selected from active group members.
- Split method selector.
- Inputs relevant to the selected method.
- Per-person calculated breakdown.
- Remove item action.

Do not show irrelevant inputs. For example, equal splitting needs no per-person amount input; assigned splitting requires exactly one selected person.

Show validation errors next to the relevant fields. Display the total and participant breakdown before saving.

## Approval interface

Show:
- Payment amount, payer, recipient, and expense.
- Accepted, pending, and declined counts.
- Each required participant's username and decision.
- Accept and Decline actions for the authenticated approver only.

The UI must display `verified` only after the backend confirms it. Do not optimistically mark a payment verified.

Include loading, empty, success, and error states.

# 12. Security and Validation

- Hash passwords with bcrypt or argon2.
- Use authenticated, protected routes.
- Enforce group membership and role authorization on every relevant endpoint.
- Validate request bodies and query parameters.
- Use Helmet and a restricted CORS configuration.
- Rate-limit authentication endpoints.
- Keep secrets in environment variables.
- Do not expose password hashes or private user data.
- Do not trust client-supplied totals, balances, approval status, or group status.
- Prevent users from approving payments for other users.
- Prevent unauthorized access to groups and their records.

# 13. MongoDB Indexes

Create and verify these indexes:

```js
User:
  { username: 1 } unique
  { email: 1 } unique

GroupMember:
  { groupId: 1, userId: 1 } unique
  { userId: 1, status: 1 }

Expense:
  { groupId: 1, createdAt: -1 }

ExpenseItem:
  { expenseId: 1, status: 1 }

ExpenseShare:
  { expenseItemId: 1, userId: 1 } unique
  { groupId: 1, userId: 1 }

ExpensePayment:
  { expenseId: 1, status: 1 }
  { groupId: 1, status: 1 }

PaymentApproval:
  { paymentId: 1, approvalVersion: 1, userId: 1 } unique
  { userId: 1, decision: 1 }

Settlement:
  { groupId: 1, status: 1 }
  { groupId: 1, createdAt: -1 }
```

Use query plans to review frequently used list and summary queries.

# 14. Testing Requirements

## Authentication and groups
- Duplicate usernames are rejected, including case-only duplicates.
- Users only see groups they belong to.
- Group member management enforces permissions.
- Active/Settled filtering and pagination return correct results.
- Pending financial activity prevents a group from being Settled.

## Expenses and splitting
- Multiple items can be created in one expense.
- Each item has its own participants.
- Different items can use different split methods.
- Equal, percentage, shares, custom, and assigned calculations are correct.
- Invalid percentages and custom totals are rejected.
- Rounding preserves the exact total.
- Tax, discount, and service charge allocations are correct.
- Editing or voiding an item recalculates affected shares.
- Unauthorized edits are rejected.

## Payments and approvals
- A new payment starts pending.
- One acceptance does not verify a payment when more approvals are required.
- The payment verifies only after every required participant accepts.
- A single decline makes it declined.
- A nonparticipant cannot approve.
- A user cannot approve for another user.
- Duplicate decisions do not duplicate accounting effects.
- Concurrent final approvals cannot verify twice.
- Pending and declined payments do not affect confirmed funding.
- Material edits invalidate the affected pending approval round.

## Balances and settlements
- Balances match verified funding and confirmed shares.
- Direct and partial settlements work.
- Intermediary payments do not clear the same liability twice.
- Over-settlement is rejected.
- Reversals preserve an auditable history.
- Settled groups have zero confirmed member balances and no pending workflows.

## Frontend
- Core flows work on mobile and desktop.
- Group tabs, search, and pagination work.
- Item participants and split controls work.
- Approval decisions update correctly.
- Loading, empty, and error states are present.
- Forms are keyboard accessible.

# 15. Optional Bonus Features

These are explicitly optional in the VellKO assignment. Implement them only after all mandatory requirements and the agreed product requirements work reliably.

## Redis
- Cache dashboard summaries and frequently accessed group metadata.
- Invalidate affected keys after relevant expense, payment, or settlement changes.
- Never treat cached balances as the authoritative ledger.

## Docker and Docker Compose
- Add Dockerfiles for client and server.
- Add Compose services for client, server, MongoDB, and optional Redis.
- Configure environment variables and health checks.
- Persist MongoDB data in a named volume.

## Other bonus improvements
- Dashboard charts and analytics.
- Advanced filtering and search across expenses and settlements.
- Query optimization and database indexing.
- Additional security hardening.

Do not delay the core working application to implement these bonuses.

# 16. Implementation Order

Build and verify in this order:

1. Repository setup, MongoDB connection, error handling, and environment configuration.
2. User registration/login and unique usernames.
3. Group creation, member management, Active/Settled listing, search, and pagination.
4. Expense and item models.
5. Split calculation service and adjustment allocation.
6. Expense and item APIs, including safe editing and soft deletion.
7. Payment records and unanimous approval workflow.
8. Balance calculation and group/individual summaries.
9. Settlement creation, completion, and history.
10. Responsive frontend for all core workflows.
11. Automated integration and end-to-end tests.
12. README, screenshots, and submission preparation.
13. Optional Redis and Docker enhancements if time permits.

Do not build the entire UI using mock data and call the project complete. Connect the screens to working APIs and a real database.

# 17. End-to-End Acceptance Scenario

Create three users: `alex`, `rahul`, and `sam`.

Create a group named `Weekend Trip` and add all three users.

Create an expense:

```text
Pizza:   ₹600 — Alex, Rahul, Sam — Equal
Coffee:  ₹200 — Alex, Rahul      — Equal
Dessert: ₹150 — Sam              — Assigned
```

Expected shares:

```text
Alex:  ₹300
Rahul: ₹300
Sam:   ₹350
Total: ₹950
```

Alex records a ₹950 payment to the restaurant.

Expected initial payment status: `pending_approval`.

Approval sequence:
1. Alex accepts: payment remains pending.
2. Rahul accepts: payment remains pending.
3. Sam accepts: payment becomes verified.

Expected confirmed balances:

```text
Alex:  +₹650
Rahul: -₹300
Sam:   -₹350
```

Record settlements:
- Rahul pays Alex ₹300.
- Sam pays Alex ₹350.

All three balances must become zero. With no pending financial operations, the group appears in Settled.

Create a new expense in the same group. It must return to Active.

Automate this scenario as an end-to-end test.

# 18. Definition of Done

The application is ready for submission only when:

- All VellKO mandatory requirements are implemented.
- Users have unique usernames and can authenticate.
- Users can create groups and manage members.
- Active and Settled group lists support search and server-side pagination.
- Users can create and manage expenses with multiple items.
- Each item supports its own participants and an appropriate split method.
- Payers and payment recipients are recorded correctly.
- Payment verification follows the agreed unanimous Accept/Decline workflow.
- Individual and group balances are calculated correctly.
- Pending payments and settlements are visible.
- Settlements can be completed and history is retained.
- Editing and deleting records does not corrupt financial calculations.
- The interface is minimal and responsive on mobile and desktop.
- The primary UI color is `#03574D`.
- Automated tests cover the critical business rules.
- README, screenshots, source code, and run instructions are ready.

Be prepared to explain the database design, split calculations, balance logic, approval workflow, API design, and important edge cases during the VellKO technical interview.
