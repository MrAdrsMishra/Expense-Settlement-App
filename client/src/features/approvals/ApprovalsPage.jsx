import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { ApprovalCard } from '../payments/ApprovalCard.jsx';
import { LoadingState, EmptyState, ErrorAlert, PaginationBar } from '../../components/UI.jsx';

export function ApprovalsPage({ onPendingCountChange }) {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fetchApprovals = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api.listPendingApprovals(page, 10);
      setItems(data.pendingApprovals || []);
      setPagination(data.pagination || null);
      if (onPendingCountChange) {
        onPendingCountChange(data.pagination?.totalItems || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load pending approvals');
    } finally {
      setLoading(false);
    }
  }, [page, onPendingCountChange]);

  useEffect(() => {
    fetchApprovals();
  }, [fetchApprovals]);

  const handleUpdated = (updatedData) => {
    setNotice(
      updatedData.payment.status === 'verified'
        ? 'Payment verified by unanimous approval.'
        : updatedData.payment.status === 'declined'
          ? 'Payment marked as declined.'
          : 'Your approval decision has been recorded.'
    );
    fetchApprovals();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Pending Payment Approvals</h1>
          <p className="page-subtitle">
            Payments require unanimous acceptance from every participating member before verification.
          </p>
        </div>
      </div>

      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      <ErrorAlert error={error} onDismiss={() => setError('')} />

      {loading ? (
        <LoadingState message="Loading pending approvals..." />
      ) : items.length === 0 ? (
        <EmptyState
          title="No pending approvals"
          description="You have no payment approvals waiting for your decision."
        />
      ) : (
        <>
          <div className="list-stack">
            {items.map((item) => (
              <ApprovalCard
                key={item.payment.id}
                approvalData={item}
                currentUserId={user?.id}
                onUpdated={handleUpdated}
              />
            ))}
          </div>
          <PaginationBar pagination={pagination} onPageChange={(p) => setPage(p)} />
        </>
      )}
    </div>
  );
}
