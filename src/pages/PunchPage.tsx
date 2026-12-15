import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, MapPin, RefreshCw, CheckCircle2, LogIn, LogOut } from 'lucide-react';
import { ANDROID_API_KEY, apiRequest, getWebDeviceId } from '../api/client';
import { useAuthStore } from '../store/authStore';

type WorkMode = 'ONSITE' | 'WFH' | 'OFFSITE';

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const PunchPage: React.FC = () => {
  const { user } = useAuthStore();
  const empCode = user?.empCode || user?.username || '';
  const compCode = user?.compCode || '';

  const [workMode, setWorkMode] = useState<WorkMode>('ONSITE');
  const [coords, setCoords] = useState<{ lat: number; lon: number; acc: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);

  const [unitGeo, setUnitGeo] = useState<{ lat: number; lon: number; radius: number; name: string } | null>(null);
  const [todayIn, setTodayIn] = useState<string | null>(null);
  const [todayOut, setTodayOut] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [selfieBase64, setSelfieBase64] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const fetchTodayStatus = useCallback(async () => {
    if (!empCode) return;
    const todayYmd = new Date().toISOString().slice(0, 10);
    const [logsRes, unitRes] = await Promise.all([
      apiRequest<any>(`/api/attendance/android-logs/?emp_code=${encodeURIComponent(empCode)}`, {
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
      }),
      apiRequest<any>(
        `/api/mobile/Getunit_Lattitude_Longtitude_Distance/?emp_code=${encodeURIComponent(empCode)}`,
        { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
      ),
    ]);

    if (logsRes.success && logsRes.data) {
      const list = Array.isArray(logsRes.data) ? logsRes.data : logsRes.data.results || [];
      const todayRow = list.find((r: any) =>
        String(r.Date_Time || r.date_time || r.attendances_intime || '').startsWith(todayYmd)
      );
      if (todayRow) {
        setTodayIn(todayRow.Camera_intime || todayRow.camera_intime || todayRow.Attendances_intime || null);
        setTodayOut(todayRow.Camera_outtime || todayRow.camera_outtime || todayRow.Attendances_outtime || null);
      } else {
        setTodayIn(null);
        setTodayOut(null);
      }
    }

    if (unitRes.success && unitRes.data) {
      const list = Array.isArray(unitRes.data) ? unitRes.data : unitRes.data.results || [unitRes.data];
      const u = list[0];
      if (u) {
        const lat = parseFloat(u.UNIT_LATTITUDE || u.unit_latitude || '0');
        const lon = parseFloat(u.UNIT_LONGTITUDE || u.unit_longitude || '0');
        const rad = parseFloat(u.UNIT_DISTANCE || u.unit_distance || u.area_meters || '100') || 100;
        if (lat && lon) {
          setUnitGeo({ lat, lon, radius: rad, name: String(u.UNIT_NAME || u.unit_name || user?.unitName || 'Assigned Site') });
        }
      }
    }
  }, [empCode, user?.unitName]);

  const fetchGps = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }
    setGpsLoading(true);
    setGpsError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
          acc: Math.round(pos.coords.accuracy || 0),
        });
        setGpsLoading(false);
      },
      (err) => {
        setGpsError(err.message || 'Please allow Location access in Safari settings.');
        setGpsLoading(false);
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  }, []);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setSelfieBase64(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access requires HTTPS (or localhost) in Safari/Chrome.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 540 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraOpen(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 50);
    } catch (err: any) {
      setCameraError(err?.message || 'Camera permission denied. Allow camera in Safari.');
    }
  };

  const captureSelfie = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
    setSelfieBase64(dataUrl);
    stopCamera();
  };

  useEffect(() => {
    fetchTodayStatus();
    fetchGps();
    return () => stopCamera();
  }, [fetchTodayStatus, fetchGps, stopCamera]);

  const distanceM =
    coords && unitGeo ? Math.round(haversineMeters(coords.lat, coords.lon, unitGeo.lat, unitGeo.lon)) : null;

  const handlePunch = async (kind: 'PUNCH_IN' | 'PUNCH_OUT') => {
    if (!coords) {
      setFeedback({ type: 'err', text: 'Waiting for GPS coordinates. Tap Refresh GPS.' });
      return;
    }
    if (!selfieBase64) {
      setFeedback({ type: 'err', text: 'Please capture a live selfie first.' });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    const devId = getWebDeviceId();
    const baseBody = {
      emp_code: empCode,
      comp_code: compCode,
      unit_code: user?.unitCode || '',
      attendances_click: kind === 'PUNCH_IN' ? 'Attendances_cameraintime' : 'Attendances_cameraouttime',
      unit_emplatitude: String(coords.lat),
      unit_emplongtitude: String(coords.lon),
      unit_unitlatitude: unitGeo ? String(unitGeo.lat) : '0',
      unit_unitlongtitude: unitGeo ? String(unitGeo.lon) : '0',
      unit_distance: distanceM !== null ? String(distanceM) : '0',
      unit_empaddress: workMode === 'WFH' ? '[WFH] Web Punch' : workMode === 'OFFSITE' ? '[OFFSITE] Web Punch' : unitGeo?.name || 'Web Punch',
      photo_base64: selfieBase64,
    };

    let res = await apiRequest<any>('/api/attendance/android-punch/', {
      method: 'POST',
      extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
      body: {
        ...baseBody,
        work_mode: workMode,
        accuracy: coords.acc,
        mobile_imei: devId,
        device_id: devId,
      },
    });

    // Fallback for older live backends that don't support device_id / mobile_imei / work_mode / accuracy yet
    if (!res.success && res.statusCode === 500) {
      res = await apiRequest<any>('/api/attendance/android-punch/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: baseBody,
      });
    }

    // Fallback if older backend expects raw base64 without data:image/...;base64, prefix
    if (!res.success && res.statusCode === 500) {
      res = await apiRequest<any>('/api/attendance/android-punch/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          ...baseBody,
          photo_base64: selfieBase64.replace(/^data:image\/[^;]+;base64,/, ''),
        },
      });
    }
    setSubmitting(false);

    if (res.success) {
      setFeedback({
        type: 'ok',
        text: res.data?.message || (kind === 'PUNCH_IN' ? 'Punch-In recorded!' : 'Punch-Out recorded!'),
      });
      setSelfieBase64(null);
      fetchTodayStatus();
    } else {
      setFeedback({ type: 'err', text: res.error || 'Punch failed. Please try again.' });
    }
  };

  return (
    <div>
      {/* Today Status Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: 12, color: '#64748B', fontWeight: 700 }}>TODAY'S STATUS</div>
            <div style={{ fontSize: 15, fontWeight: 800, marginTop: 2 }}>
              {todayOut
                ? 'Shift Completed'
                : todayIn
                ? 'Shift Active (Punched In)'
                : 'Not Punched In Yet'}
            </div>
          </div>
          <span
            className="badge"
            style={{
              background: todayIn ? '#DCFCE7' : '#FEF3C7',
              color: todayIn ? '#15803D' : '#B45309',
            }}
          >
            {todayIn ? `IN: ${String(todayIn).slice(11, 16) || todayIn}` : 'PENDING'}
          </span>
        </div>
      </div>

      {/* Work Mode */}
      <div className="card">
        <div className="label" style={{ marginTop: 0 }}>Work Mode</div>
        <div className="pill-row" style={{ marginBottom: 0 }}>
          {(['ONSITE', 'WFH', 'OFFSITE'] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`pill ${workMode === m ? 'active' : ''}`}
              onClick={() => setWorkMode(m)}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {/* GPS Location Card */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14 }}>
            <MapPin size={16} color="#C62828" /> Live GPS Location
          </div>
          <button
            type="button"
            onClick={fetchGps}
            disabled={gpsLoading}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              border: '1px solid #E2E8F0',
              background: '#FAF8F2',
              borderRadius: 8,
              padding: '5px 9px',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={12} /> {gpsLoading ? 'Locating...' : 'Refresh'}
          </button>
        </div>

        {coords ? (
          <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.5 }}>
            <div>Lat: <b>{coords.lat.toFixed(6)}</b> • Lng: <b>{coords.lon.toFixed(6)}</b></div>
            <div>Accuracy: <b>{coords.acc}m</b>{distanceM !== null ? ` • Distance from site: ${distanceM}m` : ''}</div>
          </div>
        ) : (
          <div style={{ fontSize: 12.5, color: '#B91C1C' }}>
            {gpsError || 'Fetching GPS location...'}
          </div>
        )}
      </div>

      {/* Live Selfie Camera Card */}
      <div className="card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14, marginBottom: 10 }}>
          <Camera size={16} color="#C62828" /> Live Selfie Verification
        </div>

        <div className="camera-box">
          {selfieBase64 ? (
            <img src={selfieBase64} alt="Captured selfie" />
          ) : cameraOpen ? (
            <video ref={videoRef} playsInline muted autoPlay />
          ) : (
            <span style={{ color: '#94A3B8', fontSize: 13 }}>Tap "Open Camera" to take selfie</span>
          )}
        </div>

        {cameraError ? (
          <div style={{ color: '#B91C1C', fontSize: 12, marginBottom: 8 }}>{cameraError}</div>
        ) : null}

        {!cameraOpen ? (
          <button type="button" className="btn btn-outline" onClick={startCamera}>
            <Camera size={16} /> {selfieBase64 ? 'Retake Selfie' : 'Open Camera'}
          </button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={captureSelfie}>
            <CheckCircle2 size={16} /> Capture Photo
          </button>
        )}
      </div>

      {feedback ? (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 12,
            marginBottom: 12,
            background: feedback.type === 'ok' ? '#DCFCE7' : '#FEE2E2',
            color: feedback.type === 'ok' ? '#15803D' : '#B91C1C',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {feedback.text}
        </div>
      ) : null}

      <div style={{ display: 'flex', gap: 10 }}>
        <button
          type="button"
          className="btn btn-success"
          disabled={submitting || Boolean(todayIn)}
          onClick={() => handlePunch('PUNCH_IN')}
        >
          <LogIn size={16} /> {submitting ? 'Saving...' : 'Punch IN'}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={submitting || !todayIn || Boolean(todayOut)}
          onClick={() => handlePunch('PUNCH_OUT')}
        >
          <LogOut size={16} /> {submitting ? 'Saving...' : 'Punch OUT'}
        </button>
      </div>
    </div>
  );
};
