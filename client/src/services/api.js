const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredToken() {
  return localStorage.getItem('settlemint_token') || '';
}

export function setStoredToken(token) {
  if (token) {
    localStorage.setItem('settlemint_token', token);
  } else {
    localStorage.removeItem('settlemint_token');
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const authToken = token !== undefined ? token : getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const json = await res.json().catch(() => null);

  if (!res.ok || !json?.success) {
    const errObj = json?.error || {};
    throw new ApiError(
      res.status,
      errObj.code || 'REQUEST_FAILED',
      errObj.message || `Request failed (${res.status})`,
      errObj.details || []
    );
  }

  return json.data;
}

export const api = {
  // Auth & Users
  register: (payload) => request('/auth/register', { method: 'POST', body: payload }),
  login: (payload) => request('/auth/login', { method: 'POST', body: payload }),
  getMe: () => request('/auth/me'),
  searchUsers: (q) => request(`/users/search?q=${encodeURIComponent(q)}`),
  getMyBalances: () => request('/users/me/balances'),
  getMyExpenses: (page = 1, limit = 10) =>
    request(`/users/me/expenses?page=${page}&limit=${limit}`),

  // Groups
  getGroupsSummary: () => request('/groups/summary'),
  listGroups: ({ status = 'active', page = 1, limit = 10, search = '' } = {}) => {
    const params = new URLSearchParams({ status, page: String(page), limit: String(limit) });
    if (search.trim()) params.set('search', search.trim());
    return request(`/groups?${params.toString()}`);
  },
  createGroup: (payload) => request('/groups', { method: 'POST', body: payload }),
  getGroup: (groupId) => request(`/groups/${groupId}`),
  updateGroup: (groupId, payload) =>
    request(`/groups/${groupId}`, { method: 'PATCH', body: payload }),
  addGroupMember: (groupId, payload) =>
    request(`/groups/${groupId}/members`, { method: 'POST', body: payload }),
  removeGroupMember: (groupId, userId) =>
    request(`/groups/${groupId}/members/${userId}`, { method: 'DELETE' }),
  getGroupBalances: (groupId) => request(`/groups/${groupId}/balances`),
  getGroupSummary: (groupId) => request(`/groups/${groupId}/summary`),

  // Expenses
  listGroupExpenses: (groupId, { page = 1, limit = 10, search = '', status = '' } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (search.trim()) params.set('search', search.trim());
    if (status) params.set('status', status);
    return request(`/groups/${groupId}/expenses?${params.toString()}`);
  },
  createExpense: (groupId, payload) =>
    request(`/groups/${groupId}/expenses`, { method: 'POST', body: payload }),
  getExpense: (expenseId) => request(`/expenses/${expenseId}`),
  updateExpense: (expenseId, payload) =>
    request(`/expenses/${expenseId}`, { method: 'PATCH', body: payload }),
  voidExpenseItem: (expenseId, itemId) =>
    request(`/expenses/${expenseId}/items/${itemId}`, { method: 'DELETE' }),

  // Payments & Approvals
  createPayment: (expenseId, payload) =>
    request(`/expenses/${expenseId}/payments`, { method: 'POST', body: payload }),
  listExpensePayments: (expenseId) => request(`/expenses/${expenseId}/payments`),
  listPendingApprovals: (page = 1, limit = 10) =>
    request(`/payments/pending-approvals?page=${page}&limit=${limit}`),
  getPaymentApprovals: (paymentId) => request(`/payments/${paymentId}/approvals`),
  submitPaymentDecision: (paymentId, decision) =>
    request(`/payments/${paymentId}/decision`, { method: 'POST', body: { decision } }),
  cancelPayment: (paymentId) =>
    request(`/payments/${paymentId}/cancel`, { method: 'POST' }),
  reversePayment: (paymentId, reason) =>
    request(`/payments/${paymentId}/reverse`, { method: 'POST', body: { reason } }),

  // Settlements
  listGroupSettlements: (groupId, { page = 1, limit = 10, status = '' } = {}) => {
    const params = new URLSearchParams({ page: String(page), limit: String(limit) });
    if (status) params.set('status', status);
    return request(`/groups/${groupId}/settlements?${params.toString()}`);
  },
  createSettlement: (groupId, payload) =>
    request(`/groups/${groupId}/settlements`, { method: 'POST', body: payload }),
  completeSettlement: (settlementId) =>
    request(`/settlements/${settlementId}/complete`, { method: 'POST' }),
  cancelSettlement: (settlementId) =>
    request(`/settlements/${settlementId}/cancel`, { method: 'POST' }),
  reverseSettlement: (settlementId, reason) =>
    request(`/settlements/${settlementId}/reverse`, { method: 'POST', body: { reason } }),
};
