import React, { useState } from 'react';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useApprovalFeed } from '../../hooks/useApprovalFeed.js';
import { ApprovalCard } from '../payments/ApprovalCard.jsx';
import { LoadingState, EmptyState, ErrorAlert, PaginationBar } from '../../components/UI.jsx';

export function ApprovalsPage({ onPendingCountChange }) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const [notice, setNotice] = useState('');

  const {
    visibleItems,
    pagination,
    loading,
    error,
    setError,
    handleDecisionUpdated,
  } = useApprovalFeed({ page, onPendingCountChange });

  const handleUpdated = (updatedData) => {
    setNotice(
      updatedData.payment.status === 'verified'
        ? 'Payment accepted and verified.'
        : updatedData.payment.status === 'declined'
          ? 'Payment marked as declined.'
          : 'Your approval decision has been recorded.'
    );
    handleDecisionUpdated(updatedData);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Payment Approvals</h1>
          <p className="page-subtitle">
            Payments you recorded are read-only until accepted or declined by another participating member.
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
      ) : visibleItems.length === 0 ? (
        <EmptyState
          title="No pending approvals"
          description="You have no payment approvals waiting for your decision."
        />
      ) : (
        <>
          <div className="list-stack">
            {visibleItems.map((item) => (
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
