import React, { useCallback, useEffect, useState } from 'react';
import { Calendar as CalendarIcon, RefreshCw } from 'lucide-react';
import { ANDROID_API_KEY, apiRequest } from '../api/client';
import { useAuthStore } from '../store/authStore';

export const CalendarPage: React.FC = () => {
  const { user } = useAuthStore();
  const empCode = user?.empCode || user?.username || '';
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadLogs = useCallback(async () => {
    if (!empCode) return;
    setLoading(true);
    const res = await apiRequest<any>(
      `/api/attendance/android-logs/?emp_code=${encodeURIComponent(empCode)}`,
      { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
    );
    if (res.success && res.data) {
      const list = Array.isArray(res.data) ? res.data : res.data.results || [];
      setLogs(list);
    } else {
      setLogs([]);
    }
    setLoading(false);
  }, [empCode]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div>
      <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <CalendarIcon size={18} color="#C62828" />
          <div>
            <div style={{ fontWeight: 800, fontSize: 15 }}>Punch Records</div>
            <div style={{ fontSize: 12, color: '#64748B' }}>{logs.length} entries found</div>
          </div>
        </div>
        <button
          type="button"
          onClick={loadLogs}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            border: '1px solid #E2E8F0',
            background: '#FAF8F2',
            borderRadius: 8,
            padding: '6px 10px',
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={12} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="card" style={{ textAlign: 'center', color: '#64748B', fontSize: 13 }}>
          Loading attendance logs...
        </div>
      ) : logs.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: '#64748B', fontSize: 13 }}>
          No punch records found yet.
        </div>
      ) : (
        logs.slice(0, 40).map((row, idx) => {
          const dt = String(row.Date_Time || row.date_time || '').slice(0, 10);
          const inT = String(row.Camera_intime || row.camera_intime || row.Attendances_intime || '—');
          const outT = String(row.Camera_outtime || row.camera_outtime || row.Attendances_outtime || '—');
          return (
            <div key={row.Id || row.id || idx} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <span style={{ fontWeight: 800, fontSize: 14 }}>{dt || 'Record'}</span>
                <span className="badge" style={{ background: '#DCFCE7', color: '#15803D' }}>
                  {row.UNIT_CODE || row.unit_code || 'PUNCHED'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#475569' }}>
                <span>IN: <b>{inT}</b></span>
                <span>OUT: <b>{outT}</b></span>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
};
