import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { LayoutDashboard, Users, CheckSquare, User as UserIcon, LogOut } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';

export function Layout({ pendingApprovalCount = 0 }) {
  const { user, logout } = useAuth();

  const navItems = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/groups', label: 'My Groups', icon: Users },
    {
      to: '/approvals',
      label: 'Approvals',
      icon: CheckSquare,
      badge: pendingApprovalCount > 0 ? pendingApprovalCount : null,
    },
    { to: '/profile', label: 'Profile', icon: UserIcon },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Primary navigation">
        <div className="brand">
          <div className="brand-mark">SM</div>
          <div>
            <div className="brand-title">SettleMint</div>
            <div className="brand-sub">@{user?.username}</div>
          </div>
        </div>

        <nav className="nav-list">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
              >
                <span className="nav-link-inner">
                  <Icon size={18} aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.badge ? <span className="nav-badge">{item.badge}</span> : null}
              </NavLink>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button type="button" className="btn btn-secondary" onClick={logout}>
            <LogOut size={16} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="mobile-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div className="brand-mark" style={{ width: 28, height: 28, fontSize: '0.8rem' }}>
              SM
            </div>
            <span style={{ fontWeight: 700 }}>SettleMint</span>
          </div>
          <span className="text-muted" style={{ fontSize: '0.85rem' }}>
            @{user?.username}
          </span>
        </header>

        <main className="page-container">
          <Outlet />
        </main>

        <nav className="bottom-nav" aria-label="Mobile navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `bottom-nav-link ${isActive ? 'active' : ''}`}
              >
                <Icon size={18} aria-hidden="true" />
                <span>
                  {item.label === 'My Groups' ? 'Groups' : item.label}
                  {item.badge ? ` (${item.badge})` : ''}
                </span>
              </NavLink>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
