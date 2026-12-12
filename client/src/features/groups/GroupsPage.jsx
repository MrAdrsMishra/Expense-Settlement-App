import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, X } from 'lucide-react';
import { api } from '../../services/api.js';
import { formatSignedPaise, formatPaise } from '../../utils/money.js';
import {
  LoadingState,
  EmptyState,
  ErrorAlert,
  PaginationBar,
  StatusBadge,
} from '../../components/UI.jsx';

export function GroupsPage({ onPendingCountChange }) {
  const [statusTab, setStatusTab] = useState('active');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);
  const [groups, setGroups] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Create group drawer/panel
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [userSearch, setUserSearch] = useState('');
  const [userResults, setUserResults] = useState([]);
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const fetchGroups = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [listData, summaryData] = await Promise.all([
        api.listGroups({ status: statusTab, page, limit: 10, search: searchQuery }),
        api.getGroupsSummary(),
      ]);
      setGroups(listData.groups || []);
      setPagination(listData.pagination || null);
      if (onPendingCountChange) {
        onPendingCountChange(summaryData.pendingApprovalCount || 0);
      }
    } catch (err) {
      setError(err.message || 'Failed to load groups');
    } finally {
      setLoading(false);
    }
  }, [statusTab, page, searchQuery, onPendingCountChange]);

  useEffect(() => {
    fetchGroups();
  }, [fetchGroups]);

  useEffect(() => {
    let active = true;
    const q = userSearch.trim();
    if (!q) {
      setUserResults([]);
      return undefined;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await api.searchUsers(q);
        if (active) setUserResults(res.users || []);
      } catch {
        if (active) setUserResults([]);
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userSearch]);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    setPage(1);
    setSearchQuery(searchInput);
  };

  const handleTabChange = (nextTab) => {
    setStatusTab(nextTab);
    setPage(1);
  };

  const handleAddMemberChip = (u) => {
    if (!selectedMembers.some((m) => m.id === u.id)) {
      setSelectedMembers([...selectedMembers, u]);
    }
    setUserSearch('');
    setUserResults([]);
  };

  const handleCreateGroup = async (e) => {
    e.preventDefault();
    setCreateError('');
    setCreating(true);
    try {
      await api.createGroup({
        name,
        description,
        memberUsernames: selectedMembers.map((m) => m.username),
      });
      setName('');
      setDescription('');
      setSelectedMembers([]);
      setShowCreate(false);
      setStatusTab('active');
      setPage(1);
      await fetchGroups();
    } catch (err) {
      setCreateError(err.message || 'Failed to create group');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Groups</h1>
          <p className="page-subtitle">
            Groups are automatically categorized as Active or Settled from ledger state.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-primary-mobile-full"
          onClick={() => setShowCreate((prev) => !prev)}
        >
          <Plus size={18} aria-hidden="true" />
          <span>{showCreate ? 'Close' : 'New Group'}</span>
        </button>
      </div>

      {showCreate && (
        <div className="card" style={{ marginBottom: 20 }}>
          <h2 className="card-title">Create New Group</h2>
          <form className="form-stack" onSubmit={handleCreateGroup}>
            <ErrorAlert error={createError} onDismiss={() => setCreateError('')} />

            <div className="grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="group-name">
                  Group Name
                </label>
                <input
                  id="group-name"
                  className="form-control"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Weekend Trip"
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="group-desc">
                  Description (optional)
                </label>
                <input
                  id="group-desc"
                  className="form-control"
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Shared trip expenses"
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="member-search-input">
                Add Members by Username
              </label>
              <input
                id="member-search-input"
                className="form-control"
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search username (e.g. rahul, sam)..."
              />
              {userResults.length > 0 && (
                <div className="list-stack" style={{ marginTop: 6 }}>
                  {userResults.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="list-row row-clickable"
                      style={{ cursor: 'pointer', textAlign: 'left' }}
                      onClick={() => handleAddMemberChip(u)}
                    >
                      <span>
                        <strong>@{u.username}</strong> · {u.displayName}
                      </span>
                      <span className="badge badge-primary">Add</span>
                    </button>
                  ))}
                </div>
              )}
              {selectedMembers.length > 0 && (
                <div className="chip-grid" style={{ marginTop: 8 }}>
                  {selectedMembers.map((m) => (
                    <span key={m.id} className="chip selected">
                      @{m.username}
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedMembers(selectedMembers.filter((x) => x.id !== m.id))
                        }
                        aria-label={`Remove @${m.username}`}
                        style={{ border: 'none', background: 'none', cursor: 'pointer', padding: 0, display: 'inline-flex' }}
                      >
                        <X size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: 10 }}>
              <button type="submit" className="btn btn-primary" disabled={creating}>
                {creating ? 'Creating...' : 'Create Group'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowCreate(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div className="tabs" role="tablist" aria-label="Group categories">
          <button
            type="button"
            role="tab"
            aria-selected={statusTab === 'active'}
            className={`tab-btn ${statusTab === 'active' ? 'active' : ''}`}
            onClick={() => handleTabChange('active')}
          >
            Active
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={statusTab === 'settled'}
            className={`tab-btn ${statusTab === 'settled' ? 'active' : ''}`}
            onClick={() => handleTabChange('settled')}
          >
            Settled
          </button>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          style={{ display: 'flex', gap: 8, flex: '1 1 260px', maxWidth: 380 }}
        >
          <input
            className="form-control"
            type="search"
            aria-label="Search groups"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search groups..."
          />
          <button type="submit" className="btn btn-secondary">
            <Search size={16} aria-hidden="true" />
            <span>Search</span>
          </button>
        </form>
      </div>

      <ErrorAlert error={error} onDismiss={() => setError('')} />

      {loading ? (
        <LoadingState message={`Loading ${statusTab} groups...`} />
      ) : groups.length === 0 ? (
        <EmptyState
          title={`No ${statusTab} groups found`}
          description={
            searchQuery
              ? 'Try clearing your search query.'
              : statusTab === 'active'
                ? 'Create a group to start tracking shared expenses.'
                : 'Groups move to Settled once all balances are zero and no approvals or settlements are pending.'
          }
        />
      ) : (
        <>
          <div className="list-stack">
            {groups.map((g) => (
              <Link
                key={g.id}
                to={`/groups/${g.id}`}
                className="list-row row-clickable"
                style={{ color: 'inherit', textDecoration: 'none' }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: '1.02rem' }}>{g.name}</span>
                    <StatusBadge status={g.status} />
                    {g.pendingApprovalCount > 0 && (
                      <span className="badge badge-warning">
                        {g.pendingApprovalCount} awaiting your approval
                      </span>
                    )}
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.86rem', marginTop: 4 }}>
                    {g.memberCount} member{g.memberCount === 1 ? '' : 's'} · Total expenses{' '}
                    {formatPaise(g.totalExpensesAmount)}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div
                    style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}
                    className={
                      g.myBalance > 0
                        ? 'text-positive'
                        : g.myBalance < 0
                          ? 'text-negative'
                          : 'text-muted'
                    }
                  >
                    {formatSignedPaise(g.myBalance)}
                  </div>
                  <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                    Your balance
                  </div>
                </div>
              </Link>
            ))}
          </div>

          <PaginationBar pagination={pagination} onPageChange={(p) => setPage(p)} />
        </>
      )}
    </div>
  );
}
