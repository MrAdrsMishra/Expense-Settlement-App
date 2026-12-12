import React from 'react';

const STATUS_BADGE_MAP = {
  active: 'badge-primary',
  settled: 'badge-success',
  verified: 'badge-success',
  completed: 'badge-success',
  accepted: 'badge-success',
  pending_approval: 'badge-warning',
  pending: 'badge-warning',
  declined: 'badge-danger',
  rejected: 'badge-danger',
  voided: 'badge-neutral',
  cancelled: 'badge-neutral',
  reversed: 'badge-danger',
};

const STATUS_LABEL_MAP = {
  pending_approval: 'Pending Approval',
  group_member: 'Group Member',
};

export function StatusBadge({ status }) {
  const cls = STATUS_BADGE_MAP[status] || 'badge-neutral';
  const label = STATUS_LABEL_MAP[status] || String(status || '').replace(/_/g, ' ');
  return <span className={`badge ${cls}`}>{label}</span>;
}

export function LoadingState({ message = 'Loading...' }) {
  return (
    <div className="empty-state" role="status" aria-live="polite">
      {message}
    </div>
  );
}

export function EmptyState({ title, description, action }) {
  return (
    <div className="empty-state">
      <div style={{ fontWeight: 600, color: 'var(--text)', marginBottom: 6 }}>{title}</div>
      {description && <div style={{ marginBottom: action ? 14 : 0 }}>{description}</div>}
      {action}
    </div>
  );
}

export function ErrorAlert({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div className="alert alert-error" role="alert">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <span>{typeof error === 'string' ? error : error.message}</span>
        {onDismiss && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            Dismiss
          </button>
        )}
      </div>
    </div>
  );
}

export function PaginationBar({ pagination, onPageChange }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  return (
    <div className="pagination-bar" aria-label="Pagination">
      <span className="text-muted" style={{ fontSize: '0.88rem' }}>
        Page {pagination.page} of {pagination.totalPages} ({pagination.totalItems} total)
      </span>
      <div style={{ display: 'flex', gap: 8 }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!pagination.hasPreviousPage}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={!pagination.hasNextPage}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
