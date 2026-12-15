import React, { useEffect, useState } from 'react';
import { Calendar, Fingerprint, FileQuestion, LogOut } from 'lucide-react';
import { useAuthStore } from './store/authStore';
import { LoginPage } from './pages/LoginPage';
import { PunchPage } from './pages/PunchPage';
import { CalendarPage } from './pages/CalendarPage';
import { QueryPage } from './pages/QueryPage';

type TabKey = 'punch' | 'calendar' | 'query';

export const App: React.FC = () => {
  const { user, isRestoring, restore, logout } = useAuthStore();
  const [tab, setTab] = useState<TabKey>('punch');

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

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h2 className="app-header-title">{user.name}</h2>
          <p className="app-header-sub">
            {user.empCode} {user.companyName ? `• ${user.companyName}` : ''}
          </p>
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
          }}
        >
          <LogOut size={14} /> Logout
        </button>
      </header>

      <main className="app-main">
        {tab === 'punch' && <PunchPage />}
        {tab === 'calendar' && <CalendarPage />}
        {tab === 'query' && <QueryPage />}
      </main>

      <nav className="bottom-nav">
        <button
          type="button"
          className={`nav-btn ${tab === 'punch' ? 'active' : ''}`}
          onClick={() => setTab('punch')}
        >
          <Fingerprint size={20} />
          <span>Punch</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'calendar' ? 'active' : ''}`}
          onClick={() => setTab('calendar')}
        >
          <Calendar size={20} />
          <span>Records</span>
        </button>
        <button
          type="button"
          className={`nav-btn ${tab === 'query' ? 'active' : ''}`}
          onClick={() => setTab('query')}
        >
          <FileQuestion size={20} />
          <span>Query</span>
        </button>
      </nav>
    </div>
  );
};

export default App;
