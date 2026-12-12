import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../../services/api.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { useApprovalFeed } from '../../hooks/useApprovalFeed.js';
import { formatPaise, formatSignedPaise } from '../../utils/money.js';
import { ApprovalCard } from '../payments/ApprovalCard.jsx';
import { LoadingState, EmptyState, ErrorAlert, StatusBadge } from '../../components/UI.jsx';

export function DashboardPage({ onPendingCountChange }) {
  const { user } = useAuth();
  const [groupSummary, setGroupSummary] = useState(null);
  const [myBalances, setMyBalances] = useState(null);
  const [myExpenses, setMyExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadSummary = useCallback(async () => {
    try {
      const [gs, bal, exp] = await Promise.all([
        api.getGroupsSummary(),
        api.getMyBalances(),
        api.getMyExpenses(1, 5),
      ]);
      setGroupSummary(gs);
      setMyBalances(bal);
      setMyExpenses(exp.expenses || []);
      if (onPendingCountChange) {
        onPendingCountChange(gs.pendingApprovalCount || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load dashboard');
    } finally {
      setLoading(false);
    }
  }, [onPendingCountChange]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  const {
    visibleItems: approvalItems,
    handleDecisionUpdated,
  } = useApprovalFeed({
    page: 1,
    onPendingCountChange,
    onVerified: loadSummary,
  });

  if (loading) return <LoadingState message="Loading dashboard..." />;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Overview of your group balances, expenses, and approvals.</p>
        </div>
        <Link to="/groups" className="btn btn-primary btn-primary-mobile-full">
          View My Groups
        </Link>
      </div>

      <ErrorAlert error={error} onDismiss={() => setError('')} />

      {groupSummary && myBalances && (
        <>
          <div className="grid-4" style={{ marginBottom: 20 }}>
            <div className="stat-card">
              <div className="stat-label">Owed to You</div>
              <div className="stat-value text-positive">
                {formatPaise(myBalances.totalOwedToMe)}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">You Owe</div>
              <div className="stat-value text-negative">
                {formatPaise(myBalances.totalIOwe)}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Groups (Active / Settled)</div>
              <div className="stat-value">
                {groupSummary.activeCount} / {groupSummary.settledCount}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Pending Approvals</div>
              <div className="stat-value" style={{ color: 'var(--warning)' }}>
                {myBalances.pendingApprovalCount}
              </div>
            </div>
          </div>

          {approvalItems.length > 0 && (
            <section style={{ marginBottom: 20 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 10,
                }}
              >
                <h2 className="card-title" style={{ margin: 0 }}>
                  Payment Approvals
                </h2>
                <Link to="/approvals" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                  View all approvals
                </Link>
              </div>
              <div className="list-stack">
                {approvalItems.map((item) => (
                  <ApprovalCard
                    key={item.payment.id}
                    approvalData={item}
                    currentUserId={user?.id}
                    onUpdated={handleDecisionUpdated}
                  />
                ))}
              </div>
            </section>
          )}

          <div className="grid-2">
            <section className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 className="card-title" style={{ margin: 0 }}>Group Balances</h2>
                <Link to="/groups" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                  All groups
                </Link>
              </div>
              {myBalances.groupBalances.length === 0 ? (
                <EmptyState
                  title="No groups yet"
                  description="Create a group to start splitting expenses."
                />
              ) : (
                <div className="list-stack">
                  {myBalances.groupBalances.map((gb) => (
                    <Link
                      key={gb.groupId}
                      to={`/groups/${gb.groupId}`}
                      className="list-row row-clickable"
                      style={{ color: 'inherit', textDecoration: 'none' }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{gb.groupName}</div>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                          <StatusBadge status={gb.status} />
                          {gb.pendingApprovalCount > 0 && (
                            <span className="badge badge-warning">
                              {gb.pendingApprovalCount} pending approval
                            </span>
                          )}
                        </div>
                      </div>
                      <div
                        style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                        className={
                          gb.netBalance > 0
                            ? 'text-positive'
                            : gb.netBalance < 0
                              ? 'text-negative'
                              : 'text-muted'
                        }
                      >
                        {formatSignedPaise(gb.netBalance)}
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h2 className="card-title" style={{ margin: 0 }}>Your Recent Expenses</h2>
                <Link to="/approvals" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
                  Pending approvals
                </Link>
              </div>
              {myExpenses.length === 0 ? (
                <EmptyState
                  title="No expenses yet"
                  description="Expenses you create or participate in will appear here."
                />
              ) : (
                <div className="list-stack">
                  {myExpenses.map((exp) => (
                    <Link
                      key={exp.id}
                      to={`/expenses/${exp.id}`}
                      className="list-row row-clickable"
                      style={{ color: 'inherit', textDecoration: 'none' }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{exp.title}</div>
                        <div className="text-muted" style={{ fontSize: '0.84rem' }}>
                          {exp.groupName} · Total {formatPaise(exp.totalAmount)}
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontWeight: 700 }}>{formatPaise(exp.myShare)}</div>
                        <div className="text-muted" style={{ fontSize: '0.78rem' }}>Your share</div>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
