import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, Ban } from 'lucide-react';
import { api } from '../../services/api.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { formatPaise, rupeesToPaise, paiseToRupeesInput } from '../../utils/money.js';
import { ApprovalCard } from '../payments/ApprovalCard.jsx';
import { LoadingState, ErrorAlert, StatusBadge } from '../../components/UI.jsx';

export function ExpenseDetailsPage() {
  const { expenseId } = useParams();
  const { user } = useAuth();

  const [details, setDetails] = useState(null);
  const [members, setMembers] = useState([]);
  const [paymentsWithApprovals, setPaymentsWithApprovals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Record payment form state
  const [showPayForm, setShowPayForm] = useState(false);
  const [payerType, setPayerType] = useState('user');
  const [paidBy, setPaidBy] = useState('');
  const [externalName, setExternalName] = useState('');
  const [paidToType, setPaidToType] = useState('vendor');
  const [vendorName, setVendorName] = useState('');
  const [recipientMemberId, setRecipientMemberId] = useState('');
  const [amountRupees, setAmountRupees] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const expData = await api.getExpense(expenseId);
      setDetails(expData);

      const [groupData, payData] = await Promise.all([
        api.getGroup(expData.expense.groupId),
        api.listExpensePayments(expenseId),
      ]);
      setMembers(groupData.members || []);
      const payList = payData.payments || [];

      const approvalDetails = await Promise.all(
        payList.map((p) => api.getPaymentApprovals(p.id))
      );
      setPaymentsWithApprovals(approvalDetails);

      if (!paidBy && user?.id) setPaidBy(user.id);
      if (!amountRupees && expData.expense.remainingToFund > 0) {
        setAmountRupees(paiseToRupeesInput(expData.expense.remainingToFund));
      }
    } catch (err) {
      setError(err.message || 'Failed to load expense details');
    } finally {
      setLoading(false);
    }
  }, [expenseId, user?.id]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleVoidItem = async (itemId) => {
    setError('');
    try {
      await api.voidExpenseItem(expenseId, itemId);
      setNotice('Item voided and shares recalculated.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Could not void item');
    }
  };

  const handleCreatePayment = async (e) => {
    e.preventDefault();
    setError('');
    setSubmittingPay(true);
    try {
      const payload = {
        payerType,
        ...(payerType === 'user'
          ? { paidBy }
          : { externalPayer: { name: externalName, reference: '' } }),
        paidTo:
          paidToType === 'vendor'
            ? { type: 'vendor', vendorName }
            : { type: 'group_member', memberId: recipientMemberId },
        amount: rupeesToPaise(amountRupees),
      };
      await api.createPayment(expenseId, payload);
      setShowPayForm(false);
      setNotice('Payment recorded as Pending Approval. Every participant must accept to verify it.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Failed to record payment');
    } finally {
      setSubmittingPay(false);
    }
  };

  if (loading) return <LoadingState message="Loading expense..." />;
  if (!details) return <ErrorAlert error={error || 'Expense not found'} />;

  const { expense, items, memberShares } = details;
  const isCreator = expense.createdBy?.id === user?.id;

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link
          to={`/groups/${expense.groupId}`}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to Group</span>
        </Link>
      </div>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{expense.title}</h1>
            <StatusBadge status={expense.status} />
          </div>
          <p className="page-subtitle">
            Created by @{expense.createdBy?.username} ·{' '}
            {new Date(expense.createdAt).toLocaleString()}
          </p>
        </div>

        {expense.status === 'active' && (
          <button
            type="button"
            className="btn btn-primary btn-primary-mobile-full"
            onClick={() => setShowPayForm((p) => !p)}
          >
            <Plus size={16} aria-hidden="true" />
            <span>{showPayForm ? 'Cancel Payment' : 'Record Payment'}</span>
          </button>
        )}
      </div>

      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      <ErrorAlert error={error} onDismiss={() => setError('')} />

      <div className="grid-4" style={{ marginBottom: 20 }}>
        <div className="stat-card">
          <div className="stat-label">Subtotal</div>
          <div className="stat-value">{formatPaise(expense.subtotal)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Adjustments</div>
          <div className="stat-value">{formatPaise(expense.adjustmentTotal)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Expense</div>
          <div className="stat-value" style={{ color: 'var(--primary)' }}>
            {formatPaise(expense.totalAmount)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Verified Vendor Funding</div>
          <div className="stat-value text-positive">
            {formatPaise(expense.verifiedVendorTotal)}
          </div>
        </div>
      </div>

      {showPayForm && (
        <section className="card" style={{ marginBottom: 20 }}>
          <h2 className="card-title">Record Payment</h2>
          <form className="form-stack" onSubmit={handleCreatePayment}>
            <div className="grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="pay-payer-type">
                  Payer Type
                </label>
                <select
                  id="pay-payer-type"
                  className="form-control"
                  value={payerType}
                  onChange={(e) => setPayerType(e.target.value)}
                >
                  <option value="user">Group Member</option>
                  <option value="external">External Payer</option>
                </select>
              </div>

              {payerType === 'user' ? (
                <div className="form-group">
                  <label className="form-label" htmlFor="pay-paid-by">
                    Paid By
                  </label>
                  <select
                    id="pay-paid-by"
                    className="form-control"
                    value={paidBy}
                    onChange={(e) => setPaidBy(e.target.value)}
                    required
                  >
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        @{m.user.username} ({m.user.displayName})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label" htmlFor="pay-ext-name">
                    External Payer Name
                  </label>
                  <input
                    id="pay-ext-name"
                    className="form-control"
                    type="text"
                    required
                    value={externalName}
                    onChange={(e) => setExternalName(e.target.value)}
                    placeholder="e.g. Company Card"
                  />
                </div>
              )}
            </div>

            <div className="grid-3">
              <div className="form-group">
                <label className="form-label" htmlFor="pay-to-type">
                  Recipient Type
                </label>
                <select
                  id="pay-to-type"
                  className="form-control"
                  value={paidToType}
                  onChange={(e) => setPaidToType(e.target.value)}
                >
                  <option value="vendor">Vendor / Merchant</option>
                  <option value="group_member">Group Member</option>
                </select>
              </div>

              {paidToType === 'vendor' ? (
                <div className="form-group">
                  <label className="form-label" htmlFor="pay-vendor-name">
                    Vendor Name
                  </label>
                  <input
                    id="pay-vendor-name"
                    className="form-control"
                    type="text"
                    required
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    placeholder="e.g. Beachside Restaurant"
                  />
                </div>
              ) : (
                <div className="form-group">
                  <label className="form-label" htmlFor="pay-member-rec">
                    Recipient Member
                  </label>
                  <select
                    id="pay-member-rec"
                    className="form-control"
                    value={recipientMemberId}
                    onChange={(e) => setRecipientMemberId(e.target.value)}
                    required
                  >
                    <option value="">Select member...</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        @{m.user.username}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-group">
                <label className="form-label" htmlFor="pay-amount">
                  Amount (₹)
                </label>
                <input
                  id="pay-amount"
                  className="form-control"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={amountRupees}
                  onChange={(e) => setAmountRupees(e.target.value)}
                />
              </div>
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={submittingPay}>
                {submittingPay ? 'Submitting...' : 'Submit Payment for Approval'}
              </button>
            </div>
          </form>
        </section>
      )}

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <section className="card">
          <h2 className="card-title">Items &amp; Splits</h2>
          <div className="list-stack">
            {items.map((item) => (
              <div
                key={item.id}
                style={{
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  padding: 12,
                  opacity: item.status === 'voided' ? 0.65 : 1,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{item.name}</strong>
                    <span className="badge badge-neutral">{item.splitType}</span>
                    {item.status === 'voided' && <StatusBadge status="voided" />}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong>{formatPaise(item.baseAmount)}</strong>
                    {item.status === 'active' && isCreator && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleVoidItem(item.id)}
                        title="Void item"
                      >
                        <Ban size={14} aria-hidden="true" />
                        <span>Void</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="text-muted" style={{ fontSize: '0.84rem', marginBottom: 8 }}>
                  Qty {item.quantity} × {formatPaise(item.unitPrice)}
                </div>
                {item.shares.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: '0.86rem' }}>
                    {item.shares.map((s) => (
                      <span key={s.userId} className="badge badge-primary">
                        @{s.user?.username}: {formatPaise(s.finalShare)}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>

        <section className="card">
          <h2 className="card-title">Member Share Totals</h2>
          <div className="list-stack">
            {memberShares.map((ms) => (
              <div key={ms.userId} className="list-row">
                <div>
                  <strong>@{ms.user?.username}</strong>
                  <div className="text-muted" style={{ fontSize: '0.82rem' }}>
                    Base {formatPaise(ms.baseShare)} · Adj {formatPaise(ms.adjustmentShare)}
                  </div>
                </div>
                <strong>{formatPaise(ms.finalShare)}</strong>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section>
        <h2 className="card-title">Payments &amp; Approval History</h2>
        {paymentsWithApprovals.length === 0 ? (
          <div className="card text-muted">
            No payments recorded for this expense yet.
          </div>
        ) : (
          <div className="list-stack">
            {paymentsWithApprovals.map((pa) => (
              <ApprovalCard
                key={pa.payment.id}
                approvalData={pa}
                currentUserId={user?.id}
                onUpdated={() => loadAll()}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
