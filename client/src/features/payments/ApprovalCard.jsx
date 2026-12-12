import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { formatPaise } from '../../utils/money.js';
import { StatusBadge, ErrorAlert } from '../../components/UI.jsx';

export function ApprovalCard({ approvalData, currentUserId, onUpdated }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { payment, approvals = [], approvalSummary, canDecide, myDecision } = approvalData;

  const payerLabel =
    payment.payerType === 'user'
      ? `@${payment.paidBy?.username || 'member'}`
      : `${payment.externalPayer?.name || 'External'} (External)`;

  const recipientLabel =
    payment.paidTo?.type === 'vendor'
      ? `${payment.paidTo.vendorName} (Vendor)`
      : `@${payment.paidTo?.member?.username || 'member'}`;

  const handleDecision = async (decision) => {
    setSubmitting(true);
    setError('');
    try {
      const updated = await api.submitPaymentDecision(payment.id, decision);
      if (onUpdated) onUpdated(updated);
    } catch (err) {
      setError(err.message || 'Failed to submit decision');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <article className="card">
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          gap: 12,
          marginBottom: 12,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '1.12rem' }}>{formatPaise(payment.amount)}</strong>
            <StatusBadge status={payment.status} />
            <span className="badge badge-neutral">v{payment.approvalVersion}</span>
          </div>
          <div className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
            Paid by <strong>{payerLabel}</strong> to <strong>{recipientLabel}</strong>
          </div>
          {payment.expenseTitle && (
            <div style={{ fontSize: '0.86rem', marginTop: 4 }}>
              Expense:{' '}
              <Link to={`/expenses/${payment.expenseId}`} style={{ fontWeight: 600 }}>
                {payment.expenseTitle}
              </Link>
              {payment.groupName ? ` · ${payment.groupName}` : ''}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: '0.84rem' }}>
          <span className="badge badge-success">Accepted: {approvalSummary.accepted}</span>
          <span className="badge badge-warning">Pending: {approvalSummary.pending}</span>
          <span className="badge badge-danger">Declined: {approvalSummary.declined}</span>
        </div>
      </div>

      <ErrorAlert error={error} onDismiss={() => setError('')} />

      <div style={{ marginTop: 10, marginBottom: 12 }}>
        <div className="stat-label" style={{ marginBottom: 6 }}>
          Required Participants ({approvalSummary.total})
        </div>
        <div className="chip-grid">
          {approvals.map((a) => (
            <div
              key={a.userId}
              className="list-row"
              style={{ padding: '6px 12px', gap: 8, borderRadius: 999 }}
            >
              <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                @{a.user?.username || a.userId}
                {a.userId === currentUserId ? ' (You)' : ''}
              </span>
              <StatusBadge status={a.decision} />
            </div>
          ))}
        </div>
      </div>

      {canDecide && payment.status === 'pending_approval' && (
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
            paddingTop: 10,
            borderTop: '1px solid var(--border)',
          }}
        >
          <button
            type="button"
            className="btn btn-primary"
            disabled={submitting || myDecision === 'accepted'}
            onClick={() => handleDecision('accept')}
          >
            <Check size={16} aria-hidden="true" />
            <span>{myDecision === 'accepted' ? 'Accepted' : 'Accept Payment'}</span>
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={submitting || myDecision === 'declined'}
            onClick={() => handleDecision('decline')}
          >
            <X size={16} aria-hidden="true" />
            <span>Decline</span>
          </button>
        </div>
      )}
    </article>
  );
}
