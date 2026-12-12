import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Plus, UserPlus, UserMinus } from 'lucide-react';
import { api } from '../../services/api.js';
import { useAuth } from '../../hooks/useAuth.jsx';
import { formatPaise, formatSignedPaise, rupeesToPaise, paiseToRupeesInput } from '../../utils/money.js';
import {
  LoadingState,
  EmptyState,
  ErrorAlert,
  StatusBadge,
  PaginationBar,
} from '../../components/UI.jsx';

export function GroupDetailsPage() {
  const { groupId } = useParams();
  const { user } = useAuth();

  const [tab, setTab] = useState('expenses');
  const [groupData, setGroupData] = useState(null);
  const [balancesData, setBalancesData] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expPagination, setExpPagination] = useState(null);
  const [expPage, setExpPage] = useState(1);
  const [expSearchInput, setExpSearchInput] = useState('');
  const [expSearch, setExpSearch] = useState('');
  const [expStatusFilter, setExpStatusFilter] = useState('');
  const [settlements, setSettlements] = useState([]);
  const [settlePagination, setSettlePagination] = useState(null);
  const [settlePage, setSettlePage] = useState(1);
  const [settleStatusFilter, setSettleStatusFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Add member state
  const [memberUsername, setMemberUsername] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState([]);

  // Create settlement state
  const [paidByUserId, setPaidByUserId] = useState('');
  const [paidToUserId, setPaidToUserId] = useState('');
  const [settleAmountRupees, setSettleAmountRupees] = useState('');
  const [submittingSettle, setSubmittingSettle] = useState(false);

  const loadGroup = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [gRes, bRes, eRes, sRes] = await Promise.all([
        api.getGroup(groupId),
        api.getGroupBalances(groupId),
        api.listGroupExpenses(groupId, {
          page: expPage,
          limit: 10,
          search: expSearch,
          status: expStatusFilter,
        }),
        api.listGroupSettlements(groupId, {
          page: settlePage,
          limit: 10,
          status: settleStatusFilter,
        }),
      ]);
      setGroupData(gRes);
      setBalancesData(bRes);
      setExpenses(eRes.expenses || []);
      setExpPagination(eRes.pagination || null);
      setSettlements(sRes.settlements || []);
      setSettlePagination(sRes.pagination || null);
    } catch (err) {
      setError(err.message || 'Failed to load group');
    } finally {
      setLoading(false);
    }
  }, [groupId, expPage, expSearch, expStatusFilter, settlePage, settleStatusFilter]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  useEffect(() => {
    let active = true;
    const q = memberUsername.trim();
    if (!q) {
      setMemberSearchResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchUsers(q);
        if (active) setMemberSearchResults(res.users || []);
      } catch {
        if (active) setMemberSearchResults([]);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [memberUsername]);

  const handleAddMember = async (usernameToAdd) => {
    setError('');
    try {
      await api.addGroupMember(groupId, { username: usernameToAdd });
      setMemberUsername('');
      setMemberSearchResults([]);
      setNotice(`Added @${usernameToAdd} to the group.`);
      await loadGroup();
    } catch (err) {
      setError(err.message || 'Could not add member');
    }
  };

  const handleRemoveMember = async (uid, uname) => {
    setError('');
    try {
      await api.removeGroupMember(groupId, uid);
      setNotice(`Removed @${uname} (historical ledger preserved).`);
      await loadGroup();
    } catch (err) {
      setError(err.message || 'Could not remove member');
    }
  };

  const handleCreateSettlement = async (e) => {
    e.preventDefault();
    setError('');
    setSubmittingSettle(true);
    try {
      await api.createSettlement(groupId, {
        paidBy: { type: 'user', userId: paidByUserId },
        paidTo: paidToUserId,
        amount: rupeesToPaise(settleAmountRupees),
      });
      setSettleAmountRupees('');
      setNotice('Settlement recorded as pending. Complete it once payment is received.');
      await loadGroup();
    } catch (err) {
      setError(err.message || 'Failed to create settlement');
    } finally {
      setSubmittingSettle(false);
    }
  };

  const handleSettlementAction = async (settlementId, action) => {
    setError('');
    try {
      if (action === 'complete') await api.completeSettlement(settlementId);
      if (action === 'cancel') await api.cancelSettlement(settlementId);
      if (action === 'reverse') await api.reverseSettlement(settlementId, 'Reversed from group view');
      setNotice(`Settlement ${action}d.`);
      await loadGroup();
    } catch (err) {
      setError(err.message || `Failed to ${action} settlement`);
    }
  };

  if (loading) return <LoadingState message="Loading group details..." />;
  if (!groupData) return <ErrorAlert error={error || 'Group not found'} />;

  const { group, members } = groupData;
  const isAdmin = group.myRole === 'admin';

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link to="/groups" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to My Groups</span>
        </Link>
      </div>

      <div className="page-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title">{group.name}</h1>
            <StatusBadge status={group.status} />
          </div>
          <p className="page-subtitle">
            {group.description || 'Shared expense group'} · {group.memberCount} active members
          </p>
        </div>

        <Link
          to={`/groups/${groupId}/expenses/new`}
          className="btn btn-primary btn-primary-mobile-full"
        >
          <Plus size={16} aria-hidden="true" />
          <span>Add Expense</span>
        </Link>
      </div>

      {notice && (
        <div className="alert alert-success" style={{ marginBottom: 14 }}>
          {notice}
        </div>
      )}
      <ErrorAlert error={error} onDismiss={() => setError('')} />

      <div className="grid-4" style={{ marginBottom: 18 }}>
        <div className="stat-card">
          <div className="stat-label">Your Balance</div>
          <div
            className={`stat-value ${
              group.myBalance > 0
                ? 'text-positive'
                : group.myBalance < 0
                  ? 'text-negative'
                  : ''
            }`}
          >
            {formatSignedPaise(group.myBalance)}
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Total Active Expenses</div>
          <div className="stat-value">{formatPaise(group.totals.totalExpensesAmount)}</div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Payments</div>
          <div className="stat-value" style={{ color: 'var(--warning)' }}>
            {group.totals.pendingPaymentCount} ({formatPaise(group.totals.pendingPaymentsAmount)})
          </div>
        </div>
        <div className="stat-card">
          <div className="stat-label">Pending Settlements</div>
          <div className="stat-value" style={{ color: 'var(--warning)' }}>
            {group.totals.pendingSettlementCount} ({formatPaise(group.totals.pendingSettlementsAmount)})
          </div>
        </div>
      </div>

      <div className="tabs" role="tablist" style={{ marginBottom: 18 }}>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'expenses'}
          className={`tab-btn ${tab === 'expenses' ? 'active' : ''}`}
          onClick={() => setTab('expenses')}
        >
          Expenses
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'balances'}
          className={`tab-btn ${tab === 'balances' ? 'active' : ''}`}
          onClick={() => setTab('balances')}
        >
          Balances &amp; Settlements
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'members'}
          className={`tab-btn ${tab === 'members' ? 'active' : ''}`}
          onClick={() => setTab('members')}
        >
          Members ({members.length})
        </button>
      </div>

      {tab === 'expenses' && (
        <section>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setExpPage(1);
                setExpSearch(expSearchInput);
              }}
              style={{ display: 'flex', gap: 8, flex: '1 1 260px', maxWidth: 400 }}
            >
              <input
                className="form-control"
                type="search"
                aria-label="Search expenses"
                value={expSearchInput}
                onChange={(e) => setExpSearchInput(e.target.value)}
                placeholder="Search expenses..."
              />
              <button type="submit" className="btn btn-secondary">
                Search
              </button>
            </form>

            <select
              aria-label="Filter expenses by status"
              className="form-control"
              style={{ width: 'auto', minWidth: 150 }}
              value={expStatusFilter}
              onChange={(e) => {
                setExpPage(1);
                setExpStatusFilter(e.target.value);
              }}
            >
              <option value="">All Statuses</option>
              <option value="active">Active</option>
              <option value="voided">Voided</option>
            </select>
          </div>

          {expenses.length === 0 ? (
            <EmptyState
              title={expSearch || expStatusFilter ? 'No matching expenses' : 'No expenses yet'}
              description={
                expSearch || expStatusFilter
                  ? 'Try clearing your expense search or status filter.'
                  : 'Add the first shared expense for this group.'
              }
              action={
                !expSearch && !expStatusFilter ? (
                  <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary">
                    Add Expense
                  </Link>
                ) : null
              }
            />
          ) : (
            <>
              <div className="list-stack">
                {expenses.map((exp) => (
                  <Link
                    key={exp.id}
                    to={`/expenses/${exp.id}`}
                    className="list-row row-clickable"
                    style={{ color: 'inherit', textDecoration: 'none' }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{exp.title}</strong>
                        <StatusBadge status={exp.status} />
                        {exp.pendingPaymentCount > 0 && (
                          <span className="badge badge-warning">
                            {exp.pendingPaymentCount} payment pending
                          </span>
                        )}
                      </div>
                      <div className="text-muted" style={{ fontSize: '0.84rem', marginTop: 4 }}>
                        {exp.activeItemCount} item{exp.activeItemCount === 1 ? '' : 's'} · Added by @
                        {exp.createdBy?.username}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <strong>{formatPaise(exp.totalAmount)}</strong>
                      <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                        Funded {formatPaise(exp.verifiedVendorAmount)}
                      </div>
                    </div>
                  </Link>
                ))}
              </div>
              <PaginationBar pagination={expPagination} onPageChange={(p) => setExpPage(p)} />
            </>
          )}
        </section>
      )}

      {tab === 'balances' && balancesData && (
        <div className="form-stack">
          <div className="grid-2">
            <section className="card">
              <h2 className="card-title">Confirmed Member Balances</h2>
              <div className="list-stack">
                {balancesData.balances.map((b) => (
                  <div key={b.userId} className="list-row">
                    <div>
                      <strong>@{b.user?.username}</strong>
                      <div className="text-muted" style={{ fontSize: '0.8rem' }}>
                        Paid {formatPaise(b.verifiedFundingCredited)} · Owed{' '}
                        {formatPaise(b.confirmedSharesOwed)}
                      </div>
                    </div>
                    <strong
                      className={
                        b.netBalance > 0
                          ? 'text-positive'
                          : b.netBalance < 0
                            ? 'text-negative'
                            : 'text-muted'
                      }
                    >
                      {formatSignedPaise(b.netBalance)}
                    </strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="card">
              <h2 className="card-title">Record Settlement</h2>
              {balancesData.suggestedSettlements?.length > 0 && (
                <div style={{ marginBottom: 14 }}>
                  <div className="stat-label" style={{ marginBottom: 6 }}>
                    Suggested Settlements (click to prefill)
                  </div>
                  <div className="list-stack">
                    {balancesData.suggestedSettlements.map((sug, i) => (
                      <button
                        key={i}
                        type="button"
                        className="list-row row-clickable"
                        style={{ cursor: 'pointer', textAlign: 'left' }}
                        onClick={() => {
                          setPaidByUserId(sug.fromUserId);
                          setPaidToUserId(sug.toUserId);
                          setSettleAmountRupees(paiseToRupeesInput(sug.amount));
                        }}
                      >
                        <span>
                          <strong>@{sug.from?.username}</strong> pays{' '}
                          <strong>@{sug.to?.username}</strong>
                        </span>
                        <span className="badge badge-primary">{formatPaise(sug.amount)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <form className="form-stack" onSubmit={handleCreateSettlement}>
                <div className="grid-2">
                  <div className="form-group">
                    <label className="form-label" htmlFor="settle-from">
                      Paid By
                    </label>
                    <select
                      id="settle-from"
                      className="form-control"
                      required
                      value={paidByUserId}
                      onChange={(e) => setPaidByUserId(e.target.value)}
                    >
                      <option value="">Select payer...</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          @{m.user.username}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="settle-to">
                      Paid To
                    </label>
                    <select
                      id="settle-to"
                      className="form-control"
                      required
                      value={paidToUserId}
                      onChange={(e) => setPaidToUserId(e.target.value)}
                    >
                      <option value="">Select recipient...</option>
                      {members.map((m) => (
                        <option key={m.id} value={m.id}>
                          @{m.user.username}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="settle-amt">
                    Amount (₹)
                  </label>
                  <input
                    id="settle-amt"
                    className="form-control"
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={settleAmountRupees}
                    onChange={(e) => setSettleAmountRupees(e.target.value)}
                  />
                </div>

                <button type="submit" className="btn btn-primary" disabled={submittingSettle}>
                  {submittingSettle ? 'Recording...' : 'Create Settlement'}
                </button>
              </form>
            </section>
          </div>

          <section className="card">
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <h2 className="card-title" style={{ margin: 0 }}>
                Settlement History
              </h2>
              <select
                aria-label="Filter settlements by status"
                className="form-control"
                style={{ width: 'auto', minWidth: 160 }}
                value={settleStatusFilter}
                onChange={(e) => {
                  setSettlePage(1);
                  setSettleStatusFilter(e.target.value);
                }}
              >
                <option value="">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="completed">Completed</option>
                <option value="cancelled">Cancelled</option>
                <option value="reversed">Reversed</option>
              </select>
            </div>
            {settlements.length === 0 ? (
              <div className="text-muted">
                {settleStatusFilter
                  ? 'No settlements match the selected filter.'
                  : 'No settlements recorded in this group yet.'}
              </div>
            ) : (
              <>
                <div className="list-stack">
                  {settlements.map((s) => (
                    <div key={s.id} className="list-row">
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong>
                            {s.paidBy.type === 'user'
                              ? `@${s.paidBy.user?.username}`
                              : s.paidBy.externalName}{' '}
                            → @{s.paidTo?.username}
                          </strong>
                          <StatusBadge status={s.status} />
                        </div>
                        <div className="text-muted" style={{ fontSize: '0.84rem', marginTop: 4 }}>
                          {formatPaise(s.amount)} · {new Date(s.createdAt).toLocaleString()}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        {s.status === 'pending' && (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => handleSettlementAction(s.id, 'complete')}
                            >
                              Complete
                            </button>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleSettlementAction(s.id, 'cancel')}
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {s.status === 'completed' && (isAdmin || s.paidTo?.id === user?.id) && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleSettlementAction(s.id, 'reverse')}
                          >
                            Reverse
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <PaginationBar pagination={settlePagination} onPageChange={(p) => setSettlePage(p)} />
              </>
            )}
          </section>
        </div>
      )}

      {tab === 'members' && (
        <div className="grid-2">
          <section className="card">
            <h2 className="card-title">Active Members</h2>
            <div className="list-stack">
              {members.map((m) => {
                const memberBal = balancesData?.balances?.find((b) => b.userId === m.id);
                const owesAmount = memberBal && memberBal.netBalance < 0 ? Math.abs(memberBal.netBalance) : 0;
                return (
                  <div key={m.id} className="list-row">
                    <div>
                      <strong>@{m.user.username}</strong> · {m.user.displayName}
                      <div style={{ marginTop: 4, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                        <span className="badge badge-neutral">{m.role}</span>
                        {owesAmount > 0 && (
                          <span className="badge badge-danger">
                            Owes {formatPaise(owesAmount)} (must settle before leaving)
                          </span>
                        )}
                      </div>
                    </div>
                    {(isAdmin || m.id === user?.id) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={owesAmount > 0}
                        title={
                          owesAmount > 0
                            ? 'Must pay/settle owed balance before leaving group'
                            : undefined
                        }
                        onClick={() => handleRemoveMember(m.id, m.user.username)}
                      >
                        <UserMinus size={14} aria-hidden="true" />
                        <span>{m.id === user?.id ? 'Leave' : 'Remove'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {isAdmin && (
            <section className="card">
              <h2 className="card-title">Add Group Member</h2>
              <div className="form-group">
                <label className="form-label" htmlFor="add-member-search">
                  Search by Username
                </label>
                <input
                  id="add-member-search"
                  className="form-control"
                  type="text"
                  value={memberUsername}
                  onChange={(e) => setMemberUsername(e.target.value)}
                  placeholder="Type a username..."
                />
              </div>
              {memberSearchResults.length > 0 && (
                <div className="list-stack" style={{ marginTop: 12 }}>
                  {memberSearchResults.map((u) => {
                    const already = members.some((m) => m.id === u.id);
                    return (
                      <div key={u.id} className="list-row">
                        <span>
                          <strong>@{u.username}</strong> · {u.displayName}
                        </span>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={already}
                          onClick={() => handleAddMember(u.username)}
                        >
                          <UserPlus size={14} aria-hidden="true" />
                          <span>{already ? 'Member' : 'Add'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
