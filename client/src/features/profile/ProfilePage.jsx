import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth.jsx';
import { api } from '../../services/api.js';
import { formatPaise, formatSignedPaise } from '../../utils/money.js';
import { LoadingState, ErrorAlert } from '../../components/UI.jsx';

export function ProfilePage() {
  const { user, logout } = useAuth();
  const [balances, setBalances] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const data = await api.getMyBalances();
        if (active) setBalances(data);
      } catch (err) {
        if (active) setError(err.message || 'Failed to load profile balances');
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingState message="Loading profile..." />;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Profile</h1>
          <p className="page-subtitle">Your unique account identity and overall ledger position.</p>
        </div>
        <button type="button" className="btn btn-secondary" onClick={logout}>
          Sign out
        </button>
      </div>

      <ErrorAlert error={error} />

      <div className="grid-2">
        <section className="card">
          <h2 className="card-title">Account Details</h2>
          <div className="form-stack">
            <div>
              <div className="stat-label">Username</div>
              <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>@{user?.username}</div>
            </div>
            <div>
              <div className="stat-label">Display Name</div>
              <div style={{ fontWeight: 600 }}>{user?.displayName || user?.username}</div>
            </div>
            <div>
              <div className="stat-label">Email</div>
              <div>{user?.email}</div>
            </div>
            <div>
              <div className="stat-label">Member Since</div>
              <div>
                {user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}
              </div>
            </div>
          </div>
        </section>

        {balances && (
          <section className="card">
            <h2 className="card-title">Overall Balance Summary</h2>
            <div className="form-stack">
              <div className="list-row">
                <span className="text-muted">Total Owed to You</span>
                <strong className="text-positive">{formatPaise(balances.totalOwedToMe)}</strong>
              </div>
              <div className="list-row">
                <span className="text-muted">Total You Owe</span>
                <strong className="text-negative">{formatPaise(balances.totalIOwe)}</strong>
              </div>
              <div className="list-row">
                <span className="text-muted">Net Position</span>
                <strong
                  className={
                    balances.netBalance > 0
                      ? 'text-positive'
                      : balances.netBalance < 0
                        ? 'text-negative'
                        : ''
                  }
                >
                  {formatSignedPaise(balances.netBalance)}
                </strong>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
