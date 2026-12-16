import React, { useEffect } from 'react';
import { LogOut, User as UserIcon } from 'lucide-react';
import { useAuthStore } from './store/authStore';
import { LoginPage } from './pages/LoginPage';
import { PunchPage } from './pages/PunchPage';

export const App: React.FC = () => {
  const { user, isRestoring, restore, logout } = useAuthStore();

  useEffect(() => {
    restore();
  }, [restore]);

  if (isRestoring) {
    return (
      <div className="app-shell" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ fontWeight: 700, color: '#64748B' }}>Loading...</div>
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const displayName = user.name || user.username;
  const subParts = [
    user.empCode,
    user.unitName || user.unitCode,
    user.companyName,
  ].filter(Boolean);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
          <div className="user-avatar" aria-hidden="true">
            <UserIcon size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <h2 className="app-header-title" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {displayName}
            </h2>
            <p className="app-header-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {subParts.join(' • ')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={logout}
          title="Sign Out"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            border: '1px solid #FECACA',
            background: '#FEF2F2',
            color: '#C62828',
            borderRadius: 10,
            padding: '7px 11px',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          <LogOut size={14} /> Logout
        </button>
      </header>

      <main className="app-main">
        <PunchPage />
      </main>
    </div>
  );
};

export default App;
