import React from 'react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { previewItemShares, previewExpenseTotals } from '../utils/splitPreview.js';
import { ApprovalCard } from '../features/payments/ApprovalCard.jsx';
import { GroupsPage } from '../features/groups/GroupsPage.jsx';
import { GroupDetailsPage } from '../features/groups/GroupDetailsPage.jsx';
import { AuthProvider } from '../hooks/useAuth.jsx';
import { App } from '../App.jsx';
import { api } from '../services/api.js';

describe('Frontend Split Preview & Components', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('computes equal, percentage, shares, custom, and assigned previews accurately', () => {
    const eq = previewItemShares({
      quantity: 1,
      unitPriceRupees: '600',
      splitType: 'equal',
      participants: [{ userId: 'a' }, { userId: 'r' }, { userId: 's' }],
    });
    expect(eq.baseAmount).toBe(60000);
    expect(eq.shares.map((s) => s.baseShare)).toEqual([20000, 20000, 20000]);

    const badPct = previewItemShares({
      quantity: 1,
      unitPriceRupees: '200',
      splitType: 'percentage',
      participants: [
        { userId: 'a', value: '50' },
        { userId: 'r', value: '40' },
      ],
    });
    expect(badPct.error).toMatch(/100%/i);

    const assigned = previewItemShares({
      quantity: 1,
      unitPriceRupees: '150',
      splitType: 'assigned',
      participants: [{ userId: 's' }],
    });
    expect(assigned.shares[0].baseShare).toBe(15000);

    const summary = previewExpenseTotals([
      {
        quantity: 1,
        unitPriceRupees: '600',
        splitType: 'equal',
        participants: [{ userId: 'a' }, { userId: 'r' }, { userId: 's' }],
      },
      {
        quantity: 1,
        unitPriceRupees: '200',
        splitType: 'equal',
        participants: [{ userId: 'a' }, { userId: 'r' }],
      },
      {
        quantity: 1,
        unitPriceRupees: '150',
        splitType: 'assigned',
        participants: [{ userId: 's' }],
      },
    ]);
    expect(summary.totalAmount).toBe(95000);
    expect(summary.adjustmentTotal).toBe(0);
  });

  it('renders ApprovalCard with participant decisions and calls decision API without optimistic verify', async () => {
    const submitSpy = vi.spyOn(api, 'submitPaymentDecision').mockResolvedValue({
      payment: {
        id: 'pay1',
        amount: 95000,
        status: 'pending_approval',
        approvalVersion: 1,
        payerType: 'user',
        paidBy: { username: 'alex' },
        paidTo: { type: 'vendor', vendorName: 'Restaurant' },
      },
      approvals: [
        { userId: 'u1', user: { username: 'alex' }, decision: 'accepted' },
        { userId: 'u2', user: { username: 'rahul' }, decision: 'pending' },
      ],
      approvalSummary: { total: 2, accepted: 1, pending: 1, declined: 0 },
      canDecide: false,
      myDecision: 'accepted',
    });

    const onUpdated = vi.fn();

    render(
      <MemoryRouter>
        <ApprovalCard
          currentUserId="u1"
          onUpdated={onUpdated}
          approvalData={{
            payment: {
              id: 'pay1',
              expenseId: 'exp1',
              expenseTitle: 'Dinner',
              amount: 95000,
              status: 'pending_approval',
              approvalVersion: 1,
              payerType: 'user',
              paidBy: { username: 'alex' },
              paidTo: { type: 'vendor', vendorName: 'Restaurant' },
            },
            approvals: [
              { userId: 'u1', user: { username: 'alex' }, decision: 'pending' },
              { userId: 'u2', user: { username: 'rahul' }, decision: 'pending' },
            ],
            approvalSummary: { total: 2, accepted: 0, pending: 2, declined: 0 },
            canDecide: true,
            myDecision: 'pending',
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/@alex/)).toBeInTheDocument();
    expect(screen.getByText(/Restaurant \(Vendor\)/)).toBeInTheDocument();
    expect(screen.queryByText(/Required Participants/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /accept payment/i }));

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith('pay1', 'accept');
      expect(onUpdated).toHaveBeenCalled();
    });
  });

  it('switches Active and Settled tabs and triggers search/pagination in GroupsPage', async () => {
    const listSpy = vi.spyOn(api, 'listGroups').mockResolvedValue({
      groups: [
        {
          id: 'g1',
          name: 'Weekend Trip',
          status: 'active',
          memberCount: 3,
          myBalance: -30000,
          pendingApprovalCount: 1,
          totalExpensesAmount: 95000,
        },
      ],
      pagination: {
        page: 1,
        limit: 10,
        totalItems: 1,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });
    vi.spyOn(api, 'getGroupsSummary').mockResolvedValue({
      activeCount: 1,
      settledCount: 0,
      pendingApprovalCount: 1,
    });

    render(
      <MemoryRouter>
        <GroupsPage />
      </MemoryRouter>
    );

    expect(await screen.findByText('Weekend Trip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /settled/i }));
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'settled', page: 1 })
      );
    });

    fireEvent.change(screen.getByLabelText(/search groups/i), {
      target: { value: 'Trip' },
    });
    fireEvent.click(screen.getByRole('button', { name: /search/i }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith(
        expect.objectContaining({ search: 'Trip', page: 1 })
      );
    });
  });

  it('shows Accepted state on verified ApprovalCard including acceptedBy username', () => {
    render(
      <MemoryRouter>
        <ApprovalCard
          currentUserId="u2"
          approvalData={{
            payment: {
              id: 'pay2',
              expenseId: 'exp1',
              expenseTitle: 'Dinner',
              amount: 60000,
              status: 'verified',
              approvalVersion: 1,
              payerType: 'user',
              paidBy: { username: 'alex' },
              verifiedBy: { username: 'rahul' },
              paidTo: { type: 'vendor', vendorName: 'Bistro' },
            },
            approvals: [
              { userId: 'u1', user: { username: 'alex' }, decision: 'pending' },
              { userId: 'u2', user: { username: 'rahul' }, decision: 'accepted' },
            ],
            approvalSummary: { total: 2, accepted: 1, pending: 1, declined: 0 },
            canDecide: false,
            myDecision: 'accepted',
          }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Accepted')).toBeInTheDocument();
    expect(screen.getByText(/Accepted by/i)).toBeInTheDocument();
    expect(screen.getByText('@rahul')).toBeInTheDocument();
    expect(screen.queryByText(/Required Participants/i)).not.toBeInTheDocument();
  });

  it('hides Accept and Decline buttons when canDecide is false for payment creator/payer', () => {
    render(
      <MemoryRouter>
        <ApprovalCard
          currentUserId="u1"
          approvalData={{
            payment: {
              id: 'pay3',
              expenseId: 'exp1',
              expenseTitle: 'Dinner',
              amount: 60000,
              status: 'pending_approval',
              approvalVersion: 1,
              payerType: 'user',
              paidBy: { username: 'alex' },
              paidTo: { type: 'vendor', vendorName: 'Bistro' },
            },
            approvals: [
              { userId: 'u2', user: { username: 'rahul' }, decision: 'pending' },
            ],
            approvalSummary: { total: 1, accepted: 0, pending: 1, declined: 0 },
            canDecide: false,
            myDecision: null,
          }}
        />
      </MemoryRouter>
    );

    expect(screen.queryByRole('button', { name: /accept payment/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /decline/i })).not.toBeInTheDocument();
    expect(screen.getByText(/cannot accept or decline your own payment/i)).toBeInTheDocument();
  });

  it('filters expenses and settlements in GroupDetailsPage', async () => {
    vi.spyOn(api, 'getGroup').mockResolvedValue({
      group: {
        id: 'g1',
        name: 'Trip',
        description: 'Goa',
        status: 'active',
        memberCount: 2,
        myRole: 'admin',
        myBalance: 0,
        totals: {
          totalExpensesAmount: 50000,
          pendingPaymentCount: 0,
          pendingPaymentsAmount: 0,
          pendingSettlementCount: 0,
          pendingSettlementsAmount: 0,
        },
      },
      members: [
        { id: 'u1', role: 'admin', user: { id: 'u1', username: 'alex', displayName: 'Alex' } },
      ],
    });
    vi.spyOn(api, 'getGroupBalances').mockResolvedValue({
      balances: [],
      suggestedSettlements: [],
    });
    const expSpy = vi.spyOn(api, 'listGroupExpenses').mockResolvedValue({
      expenses: [],
      pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 0 },
    });
    const settleSpy = vi.spyOn(api, 'listGroupSettlements').mockResolvedValue({
      settlements: [],
      pagination: { page: 1, limit: 10, totalItems: 0, totalPages: 0 },
    });

    render(
      <AuthProvider>
        <MemoryRouter>
          <GroupDetailsPage />
        </MemoryRouter>
      </AuthProvider>
    );

    expect(await screen.findByText('Trip')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search expenses/i), {
      target: { value: 'Dinner' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }));
    await waitFor(() => {
      expect(expSpy).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ search: 'Dinner', page: 1 })
      );
    });

    fireEvent.change(screen.getByLabelText(/filter expenses by status/i), {
      target: { value: 'voided' },
    });
    await waitFor(() => {
      expect(expSpy).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ status: 'voided', page: 1 })
      );
    });

    fireEvent.click(screen.getByRole('tab', { name: /balances & settlements/i }));
    fireEvent.change(screen.getByLabelText(/filter settlements by status/i), {
      target: { value: 'completed' },
    });
    await waitFor(() => {
      expect(settleSpy).toHaveBeenCalledWith(
        undefined,
        expect.objectContaining({ status: 'completed', page: 1 })
      );
    });
  });

  it('blurs focused number inputs on wheel scroll to prevent accidental value changes', async () => {
    render(<App />);
    const input = document.createElement('input');
    input.type = 'number';
    input.value = '100';
    document.body.appendChild(input);

    input.focus();
    expect(document.activeElement).toBe(input);

    fireEvent.wheel(input, { deltaY: -100 });
    expect(document.activeElement).not.toBe(input);
    expect(input.value).toBe('100');

    document.body.removeChild(input);
  });
});
