import React, { useEffect, useState } from 'react';
import { Calendar, Fingerprint, Loader2, LogOut, User as UserIcon, X } from 'lucide-react';
import { useAuthStore } from './store/authStore';
import { LoginPage } from './pages/LoginPage';
import { PunchPage } from './pages/PunchPage';
import { CalendarPage } from './pages/CalendarPage';

export const App: React.FC = () => {
  const { user, isRestoring, restore, logout } = useAuthStore();
  const [activeTab, setActiveTab] = useState<'punch' | 'calendar'>('punch');
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const handleConfirmLogout = async () => {
    setLoggingOut(true);
    try {
      await logout();
    } finally {
      setLoggingOut(false);
      setShowLogoutModal(false);
    }
  };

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
          onClick={() => setShowLogoutModal(true)}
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
        {activeTab === 'punch' ? <PunchPage /> : <CalendarPage />}
      </main>

      <nav className="bottom-nav" aria-label="Bottom Navigation">
        <button
          type="button"
          className={`nav-btn${activeTab === 'punch' ? ' active' : ''}`}
          onClick={() => setActiveTab('punch')}
        >
          <Fingerprint size={20} />
          <span>Punch</span>
        </button>
        <button
          type="button"
          className={`nav-btn${activeTab === 'calendar' ? ' active' : ''}`}
          onClick={() => setActiveTab('calendar')}
        >
          <Calendar size={20} />
          <span>Calendar</span>
        </button>
      </nav>

      {showLogoutModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 380,
              background: '#FFFFFF',
              borderRadius: 18,
              padding: 20,
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 16, color: '#0F172A' }}>
                <LogOut size={18} color="#C62828" /> Confirm Sign Out
              </div>
              <button
                type="button"
                onClick={() => !loggingOut && setShowLogoutModal(false)}
                aria-label="Close Sign Out Modal"
                style={{
                  background: '#F1F5F9',
                  border: 'none',
                  borderRadius: 8,
                  width: 30,
                  height: 30,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  color: '#475569',
                }}
              >
                <X size={16} />
              </button>
            </div>

            <p style={{ fontSize: 13.5, color: '#475569', marginBottom: 18, lineHeight: 1.45 }}>
              Kya aap sure hain ki aap <strong>{displayName}</strong> account se sign out karna chahte hain?
            </p>

            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="btn"
                style={{
                  flex: 1,
                  background: '#F1F5F9',
                  color: '#475569',
                  border: '1px solid #CBD5E1',
                }}
                onClick={() => setShowLogoutModal(false)}
                disabled={loggingOut}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                style={{
                  flex: 1,
                  background: '#DC2626',
                  color: '#FFFFFF',
                  border: 'none',
                }}
                onClick={handleConfirmLogout}
                disabled={loggingOut}
              >
                {loggingOut ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Signing out...
                  </>
                ) : (
                  'Sign Out'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
