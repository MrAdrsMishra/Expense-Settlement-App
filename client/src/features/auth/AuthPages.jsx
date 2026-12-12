import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth.jsx';
import { ErrorAlert } from '../../components/UI.jsx';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login({ identifier, password });
      navigate('/');
    } catch (err) {
      setError(err.message || 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <div className="brand" style={{ paddingLeft: 0 }}>
          <div className="brand-mark">SM</div>
          <div>
            <div className="brand-title">SettleMint</div>
            <div className="brand-sub">Smart Expense &amp; Group Settlement</div>
          </div>
        </div>

        <h1 className="page-title" style={{ fontSize: '1.35rem', marginBottom: 6 }}>
          Sign in
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 18 }}>
          Use your unique username or email to access your groups.
        </p>

        <form className="form-stack" onSubmit={handleSubmit}>
          <ErrorAlert error={error} />

          <div className="form-group">
            <label className="form-label" htmlFor="login-identifier">
              Username or Email
            </label>
            <input
              id="login-identifier"
              className="form-control"
              type="text"
              autoComplete="username"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="e.g. alex or alex@example.com"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="login-password">
              Password
            </label>
            <input
              id="login-password"
              className="form-control"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
            />
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>
        </form>

        <p className="text-muted" style={{ marginTop: 18, marginBottom: 0, fontSize: '0.9rem' }}>
          New here? <Link to="/register">Create an account</Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    username: '',
    email: '',
    displayName: '',
    password: '',
  });
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setFieldErrors({});
    setSubmitting(true);

    try {
      await register(form);
      navigate('/');
    } catch (err) {
      setError(err.message || 'Registration failed');
      if (Array.isArray(err.details)) {
        const next = {};
        err.details.forEach((d) => {
          if (d.field) next[d.field] = d.message;
        });
        setFieldErrors(next);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="card auth-card">
        <div className="brand" style={{ paddingLeft: 0 }}>
          <div className="brand-mark">SM</div>
          <div>
            <div className="brand-title">SettleMint</div>
            <div className="brand-sub">Smart Expense &amp; Group Settlement</div>
          </div>
        </div>

        <h1 className="page-title" style={{ fontSize: '1.35rem', marginBottom: 6 }}>
          Create account
        </h1>
        <p className="page-subtitle" style={{ marginBottom: 18 }}>
          Choose a globally unique username (letters, numbers, underscores).
        </p>

        <form className="form-stack" onSubmit={handleSubmit}>
          <ErrorAlert error={error} />

          <div className="form-group">
            <label className="form-label" htmlFor="reg-username">
              Username
            </label>
            <input
              id="reg-username"
              className="form-control"
              type="text"
              required
              minLength={3}
              maxLength={30}
              pattern="^[A-Za-z0-9_]+$"
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="alex_99"
            />
            {fieldErrors.username && <span className="field-error">{fieldErrors.username}</span>}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="reg-email">
              Email
            </label>
            <input
              id="reg-email"
              className="form-control"
              type="email"
              required
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              placeholder="alex@example.com"
            />
            {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="reg-displayName">
              Display Name (optional)
            </label>
            <input
              id="reg-displayName"
              className="form-control"
              type="text"
              maxLength={80}
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="Alex Morgan"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="reg-password">
              Password
            </label>
            <input
              id="reg-password"
              className="form-control"
              type="password"
              required
              minLength={8}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              placeholder="Minimum 8 characters"
            />
            {fieldErrors.password && <span className="field-error">{fieldErrors.password}</span>}
          </div>

          <button type="submit" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="text-muted" style={{ marginTop: 18, marginBottom: 0, fontSize: '0.9rem' }}>
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
