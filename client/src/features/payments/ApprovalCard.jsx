import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { formatPaise } from '../../utils/money.js';
import { StatusBadge, ErrorAlert } from '../../components/UI.jsx';

export function ApprovalCard({ approvalData, onUpdated }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const { payment, canDecide, myDecision } = approvalData;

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
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: '1.12rem' }}>{formatPaise(payment.amount)}</strong>
            {payment.status === 'verified' ? (
              <span className="badge badge-success">Accepted</span>
            ) : (
              <StatusBadge status={payment.status} />
            )}
            <span className="badge badge-neutral">v{payment.approvalVersion}</span>
          </div>
          <div className="text-muted" style={{ fontSize: '0.88rem', marginTop: 4 }}>
            Paid by <strong>{payerLabel}</strong> to <strong>{recipientLabel}</strong>
            {payment.status === 'verified' && payment.verifiedBy?.username && (
              <> · Accepted by <strong>@{payment.verifiedBy.username}</strong></>
            )}
            {payment.status === 'declined' && payment.declinedBy?.username && (
              <> · Declined by <strong>@{payment.declinedBy.username}</strong></>
            )}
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
      </div>

      <ErrorAlert error={error} onDismiss={() => setError('')} />

      {payment.status === 'pending_approval' &&
        (canDecide ? (
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              marginTop: 12,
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
        ) : (
          <div
            className="text-muted"
            style={{
              fontSize: '0.86rem',
              marginTop: 12,
              paddingTop: 10,
              borderTop: '1px solid var(--border)',
            }}
          >
            Awaiting approval from another participant (you cannot accept or decline your own payment).
          </div>
        ))}
    </article>
  );
}
