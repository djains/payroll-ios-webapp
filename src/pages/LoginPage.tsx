import React, { useState } from 'react';
import { Lock, User, Building2, Eye, EyeOff } from 'lucide-react';
import { useAuthStore } from '../store/authStore';

const COMPANIES = [
  { id: 'ngglobal', name: 'NG Global' },
  { id: 'coreal', name: 'Coreal' },
  { id: 'turag', name: 'Turag' },
  { id: 'iss', name: 'ISS' },
];

export const LoginPage: React.FC = () => {
  const { login, isLoading, error } = useAuthStore();
  const [company, setCompany] = useState(COMPANIES[0].name);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await login(username, password, company);
  };

  return (
    <div className="app-shell" style={{ justifyContent: 'center', padding: 20 }}>
      <div className="card" style={{ marginBottom: 0 }}>
        <div style={{ textAlign: 'center', marginBottom: 18 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 16,
              background: '#FCE8E8',
              color: '#C62828',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 10,
            }}
          >
            <Building2 size={26} />
          </div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>NG Global Attendance</h1>
          <p style={{ margin: '4px 0 0', fontSize: 12.5, color: '#64748B' }}>
            Sign in to mark geolocation attendance
          </p>
        </div>

        <form onSubmit={handleSubmit}>
          <label className="label">Organization</label>
          <div className="pill-row" style={{ flexWrap: 'wrap' }}>
            {COMPANIES.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`pill ${company === c.name ? 'active' : ''}`}
                onClick={() => setCompany(c.name)}
              >
                {c.name}
              </button>
            ))}
          </div>

          <label className="label">
            <User size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Employee Code / Username
          </label>
          <input
            className="input"
            placeholder="e.g. I00001"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoComplete="username"
          />

          <label className="label">
            <Lock size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Password
          </label>
          <div style={{ position: 'relative' }}>
            <input
              className="input"
              style={{ paddingRight: 40 }}
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              style={{
                position: 'absolute',
                right: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: '#64748B',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>

          {error ? (
            <div
              style={{
                marginTop: 10,
                padding: '9px 12px',
                borderRadius: 10,
                background: '#FEE2E2',
                color: '#B91C1C',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              {error}
            </div>
          ) : null}

          <button
            type="submit"
            className="btn btn-primary"
            style={{ marginTop: 16 }}
            disabled={isLoading}
          >
            {isLoading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  );
};
