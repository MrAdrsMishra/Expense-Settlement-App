import React, { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth.jsx';
import { api } from './services/api.js';
import { Layout } from './components/Layout.jsx';
import { LoadingState } from './components/UI.jsx';
import { LoginPage, RegisterPage } from './features/auth/AuthPages.jsx';
import { DashboardPage } from './features/dashboard/DashboardPage.jsx';
import { GroupsPage } from './features/groups/GroupsPage.jsx';
import { GroupDetailsPage } from './features/groups/GroupDetailsPage.jsx';
import { AddExpensePage } from './features/expenses/AddExpensePage.jsx';
import { ExpenseDetailsPage } from './features/expenses/ExpenseDetailsPage.jsx';
import { ApprovalsPage } from './features/approvals/ApprovalsPage.jsx';
import { ProfilePage } from './features/profile/ProfilePage.jsx';

function ProtectedRoutes() {
  const { user, loading } = useAuth();
  const [pendingApprovalCount, setPendingApprovalCount] = useState(0);

  const refreshPendingCount = useCallback(async () => {
    if (!user) return;
    try {
      const summary = await api.getGroupsSummary();
      setPendingApprovalCount(summary.pendingApprovalCount || 0);
    } catch {
      // ignore transient poll error
    }
  }, [user]);

  useEffect(() => {
    refreshPendingCount();
    const interval = setInterval(refreshPendingCount, 5000);
    window.addEventListener('focus', refreshPendingCount);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', refreshPendingCount);
    };
  }, [refreshPendingCount]);

  if (loading) {
    return (
      <div className="page-container">
        <LoadingState message="Checking session..." />
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return (
    <Routes>
      <Route element={<Layout pendingApprovalCount={pendingApprovalCount} />}>
        <Route
          path="/"
          element={<DashboardPage onPendingCountChange={setPendingApprovalCount} />}
        />
        <Route
          path="/groups"
          element={<GroupsPage onPendingCountChange={setPendingApprovalCount} />}
        />
        <Route path="/groups/:groupId" element={<GroupDetailsPage />} />
        <Route path="/groups/:groupId/expenses/new" element={<AddExpensePage />} />
        <Route path="/expenses/:expenseId" element={<ExpenseDetailsPage />} />
        <Route
          path="/approvals"
          element={<ApprovalsPage onPendingCountChange={setPendingApprovalCount} />}
        />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="page-container">
        <LoadingState message="Loading..." />
      </div>
    );
  }
  if (user) {
    return <Navigate to="/" replace />;
  }
  return children;
}

export function App() {
  useEffect(() => {
    const preventWheelOnNumberInput = (e) => {
      const target = e.target;
      const active = document.activeElement;
      if (
        (active?.tagName === 'INPUT' && active.type === 'number') ||
        (target?.tagName === 'INPUT' && target.type === 'number')
      ) {
        if (active?.tagName === 'INPUT' && active.type === 'number') {
          active.blur();
        }
      }
    };

    document.addEventListener('wheel', preventWheelOnNumberInput, {
      capture: true,
      passive: true,
    });
    return () => {
      document.removeEventListener('wheel', preventWheelOnNumberInput, {
        capture: true,
      });
    };
  }, []);

  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route
            path="/login"
            element={
              <PublicRoute>
                <LoginPage />
              </PublicRoute>
            }
          />
          <Route
            path="/register"
            element={
              <PublicRoute>
                <RegisterPage />
              </PublicRoute>
            }
          />
          <Route path="/*" element={<ProtectedRoutes />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
