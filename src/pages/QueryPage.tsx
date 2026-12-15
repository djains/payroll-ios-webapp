import React, { useCallback, useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { apiRequest } from '../api/client';
import { useAuthStore } from '../store/authStore';

export const QueryPage: React.FC = () => {
  const { user } = useAuthStore();
  const empCode = user?.empCode || user?.username || '';
  const today = new Date().toISOString().slice(0, 10);

  const [date, setDate] = useState(today);
  const [inTime, setInTime] = useState('09:00');
  const [outTime, setOutTime] = useState('18:00');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [queries, setQueries] = useState<any[]>([]);
  const [unavailable, setUnavailable] = useState(false);

  const loadQueries = useCallback(async () => {
    if (!empCode) return;
    const res = await apiRequest<any>(`/api/attendance/queries/?emp_code=${encodeURIComponent(empCode)}`);
    if (res.statusCode === 404) {
      setUnavailable(true);
      return;
    }
    if (res.success && res.data) {
      setUnavailable(false);
      const list = Array.isArray(res.data) ? res.data : res.data.results || [];
      setQueries(list);
    }
  }, [empCode]);

  useEffect(() => {
    loadQueries();
  }, [loadQueries]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setMsg({ type: 'err', text: 'Please enter a reason.' });
      return;
    }
    setSubmitting(true);
    setMsg(null);
    const res = await apiRequest<any>('/api/attendance/queries/', {
      method: 'POST',
      body: {
        emp_code: empCode,
        comp_code: user?.compCode || '',
        unit_code: user?.unitCode || '',
        date,
        in_time: inTime,
        out_time: outTime,
        reason: reason.trim(),
      },
    });
    setSubmitting(false);
    if (res.statusCode === 404) {
      setUnavailable(true);
      setMsg({ type: 'err', text: 'Missed Punch Query is not enabled on the live server yet.' });
      return;
    }
    if (res.success) {
      setMsg({ type: 'ok', text: 'Attendance query submitted!' });
      setReason('');
      loadQueries();
    } else {
      setMsg({ type: 'err', text: res.error || 'Could not submit query.' });
    }
  };

  return (
    <div>
      <div className="card">
        <h3 style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 800 }}>Missed Punch Query</h3>
        {unavailable ? (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: '#FEF3C7',
              color: '#92400E',
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            Missed Punch Query is not available on the live server yet. Please use Punch In / Punch Out for now.
          </div>
        ) : (
        <form onSubmit={handleSubmit}>
          <label className="label">Date</label>
          <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} />

          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <label className="label">In Time</label>
              <input className="input" type="time" value={inTime} onChange={(e) => setInTime(e.target.value)} />
            </div>
            <div style={{ flex: 1 }}>
              <label className="label">Out Time</label>
              <input className="input" type="time" value={outTime} onChange={(e) => setOutTime(e.target.value)} />
            </div>
          </div>

          <label className="label">Reason *</label>
          <textarea
            className="input"
            rows={3}
            placeholder="e.g. Network / GPS issue during punch"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />

          {msg ? (
            <div
              style={{
                marginTop: 10,
                padding: '8px 10px',
                borderRadius: 10,
                background: msg.type === 'ok' ? '#DCFCE7' : '#FEE2E2',
                color: msg.type === 'ok' ? '#15803D' : '#B91C1C',
                fontSize: 12.5,
                fontWeight: 700,
              }}
            >
              {msg.text}
            </div>
          ) : null}

          <button type="submit" className="btn btn-primary" style={{ marginTop: 12 }} disabled={submitting}>
            <Send size={15} /> {submitting ? 'Submitting...' : 'Submit Query'}
          </button>
        </form>
        )}
      </div>

      {queries.map((q, idx) => (
        <div key={q.id || idx} className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontWeight: 800, fontSize: 13.5 }}>{q.date}</span>
            <span
              className="badge"
              style={{
                background: q.status === 'Approved' ? '#DCFCE7' : q.status === 'Rejected' ? '#FEE2E2' : '#FEF3C7',
                color: q.status === 'Approved' ? '#15803D' : q.status === 'Rejected' ? '#B91C1C' : '#B45309',
              }}
            >
              {q.status || 'Pending'}
            </span>
          </div>
          <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
            IN: {q.in_time} • OUT: {q.out_time}
          </div>
          <div style={{ fontSize: 12.5, color: '#334155', marginTop: 4 }}>{q.reason}</div>
        </div>
      ))}
    </div>
  );
};
