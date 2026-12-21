import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  MapPin,
  RefreshCw,
  CheckCircle2,
  LogIn,
  LogOut,
  Lock,
  Maximize2,
  X,
  Building2,
  Home,
  Car,
  AlertTriangle,
  Clock,
  Coffee,
  Loader2,
} from 'lucide-react';
import { ANDROID_API_KEY, apiRequest, getWebDeviceId } from '../api/client';
import { useAuthStore } from '../store/authStore';

type WorkMode = 'ONSITE' | 'WFH' | 'OFFSITE';
type PunchTab = 'map' | 'face';

// Match IHMS-M GeofencePunchScreen constants
const DEFAULT_GEOFENCE_RADIUS = 50; // metres
const PUNCH_TARGET_ACCURACY_M = 20;
const PUNCH_GPS_MAX_WAIT_MS = 15000;
const MAX_PUNCH_ACCURACY_ONSITE_M = 50;
const MAX_PUNCH_ACCURACY_OTHER_M = 100;
const NIGHT_SHIFT_LOOKBACK_HOURS = 12;
const NIGHT_SHIFT_COOLDOWN_HOURS = 2;

const WORK_MODE_STORAGE_KEY = 'ihms_web_daily_work_mode';

function getLocalYmd(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLocalDmy(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${d}/${m}/${y}`;
}

function getPersistedWorkModeForToday(empCode: string): WorkMode | null {
  try {
    const raw = localStorage.getItem(WORK_MODE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const todayKey = getLocalYmd();
    const cleanEmp = empCode.trim().toUpperCase();
    if (
      parsed?.date === todayKey &&
      (!cleanEmp || !parsed?.empCode || parsed.empCode === cleanEmp) &&
      (parsed?.workMode === 'ONSITE' || parsed?.workMode === 'WFH' || parsed?.workMode === 'OFFSITE')
    ) {
      return parsed.workMode;
    }
  } catch {
    // ignore
  }
  return null;
}

function persistWorkModeForToday(mode: WorkMode, empCode: string) {
  try {
    localStorage.setItem(
      WORK_MODE_STORAGE_KEY,
      JSON.stringify({
        date: getLocalYmd(),
        empCode: empCode.trim().toUpperCase(),
        workMode: mode,
      })
    );
  } catch {
    // ignore
  }
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

function parseDateOnly(val?: string | null): Date | null {
  if (!val) return null;
  const s = String(val).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
  }
  const dmy = s.match(/(\d{2})[\/-](\d{2})[\/-](\d{4})/);
  if (dmy) {
    return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
  }
  return null;
}

function parseLogTimestamp(rawTimeOrDt?: string | null, fallbackDate?: Date | null): Date | null {
  if (!rawTimeOrDt) return null;
  const s = String(rawTimeOrDt).trim();
  if (!s || s === '--:--' || s === 'null' || s === 'undefined') return null;

  const explicitDate = parseDateOnly(s);
  const timeMatch = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
  if (explicitDate && timeMatch) {
    let hh = parseInt(timeMatch[1], 10);
    const mm = parseInt(timeMatch[2], 10);
    const ss = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
    const mer = timeMatch[4]?.toUpperCase();
    if (mer === 'PM' && hh < 12) hh += 12;
    if (mer === 'AM' && hh === 12) hh = 0;
    return new Date(
      explicitDate.getFullYear(),
      explicitDate.getMonth(),
      explicitDate.getDate(),
      hh,
      mm,
      ss
    );
  }

  if (fallbackDate && timeMatch) {
    let hh = parseInt(timeMatch[1], 10);
    const mm = parseInt(timeMatch[2], 10);
    const ss = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
    const mer = timeMatch[4]?.toUpperCase();
    if (mer === 'PM' && hh < 12) hh += 12;
    if (mer === 'AM' && hh === 12) hh = 0;
    return new Date(
      fallbackDate.getFullYear(),
      fallbackDate.getMonth(),
      fallbackDate.getDate(),
      hh,
      mm,
      ss
    );
  }

  const parsed = new Date(s.replace(' ', 'T'));
  return isNaN(parsed.getTime()) ? null : parsed;
}

function formatTime12h(val?: string | null): string {
  if (!val) return '';
  const s = String(val).trim();
  if (!s || s === '--:--' || s === 'null' || s === 'undefined') return '';
  const hasPM = /\bPM\b/i.test(s);
  const hasAM = /\bAM\b/i.test(s);
  const m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) {
    let hh = parseInt(m[1], 10);
    const mm = m[2];
    let ampm = '';
    if (hasPM) {
      ampm = 'PM';
      hh = hh % 12 || 12;
    } else if (hasAM) {
      ampm = 'AM';
      hh = hh % 12 || 12;
    } else {
      ampm = hh >= 12 ? 'PM' : 'AM';
      hh = hh % 12 || 12;
    }
    return `${String(hh).padStart(2, '0')}:${mm} ${ampm}`;
  }
  return s.length >= 5 ? s.slice(0, 5) : '';
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildMapHtml(params: {
  isInteractive: boolean;
  isModeBypassed: boolean;
  unitLat: number;
  unitLon: number;
  unitName: string;
  activeRadius: number;
  insideGeofence: boolean;
  currentLat: number | null;
  currentLon: number | null;
}): string {
  const {
    isInteractive,
    isModeBypassed,
    unitLat,
    unitLon,
    unitName,
    activeRadius,
    insideGeofence,
    currentLat,
    currentLon,
  } = params;

  const hasUnit = unitLat !== 0 && unitLon !== 0;
  const initLat =
    isModeBypassed && currentLat !== null
      ? currentLat
      : hasUnit
      ? unitLat
      : currentLat ?? 28.6139;
  const initLon =
    isModeBypassed && currentLon !== null
      ? currentLon
      : hasUnit
      ? unitLon
      : currentLon ?? 77.209;
  const safeUnitName = escapeHtml(unitName || 'Assigned Site');

  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    body, html, #map { margin: 0; padding: 0; width: 100%; height: 100%; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #e2e8f0; }
    .pulse-ring {
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #2563eb;
      border: 3px solid #ffffff;
      box-shadow: 0 0 10px rgba(37, 99, 235, 0.9);
      animation: pulsate 1.8s infinite;
    }
    @keyframes pulsate {
      0% { transform: scale(0.9); opacity: 1; }
      50% { transform: scale(1.15); opacity: 0.85; }
      100% { transform: scale(0.9); opacity: 1; }
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var map = L.map('map', {
      zoomControl: ${isInteractive ? 'true' : 'false'},
      attributionControl: false,
      dragging: ${isInteractive ? 'true' : 'false'},
      touchZoom: ${isInteractive ? 'true' : 'false'},
      scrollWheelZoom: ${isInteractive ? 'true' : 'false'}
    }).setView([${initLat}, ${initLon}], 17);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);

    var circle = null;
    ${
      !isModeBypassed && hasUnit
        ? `
    circle = L.circle([${unitLat}, ${unitLon}], {
      color: '${insideGeofence ? '#10b981' : '#ef4444'}',
      fillColor: '${insideGeofence ? '#10b981' : '#ef4444'}',
      fillOpacity: 0.22,
      weight: 2,
      radius: ${activeRadius}
    }).addTo(map);

    var unitIcon = L.divIcon({
      html: '<div style="background:#0284c7;color:#fff;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 6px rgba(0,0,0,0.35);">🏢 ${safeUnitName}</div>',
      iconSize: [120, 24],
      iconAnchor: [60, 12]
    });
    L.marker([${unitLat}, ${unitLon}], { icon: unitIcon }).addTo(map);
    `
        : ''
    }

    var userMarker = null;
    var guideLine = null;
    var userIcon = L.divIcon({
      className: '',
      html: '<div class="pulse-ring"></div>',
      iconSize: [20, 20],
      iconAnchor: [10, 10]
    });

    function updatePosition(lat, lon, inside) {
      if (lat === null || lon === null) return;
      if (!userMarker) {
        userMarker = L.marker([lat, lon], { icon: userIcon }).addTo(map);
      } else {
        userMarker.setLatLng([lat, lon]);
      }

      if (circle && typeof inside === 'boolean') {
        var c = inside ? '#10b981' : '#ef4444';
        circle.setStyle({ color: c, fillColor: c });
      }

      ${
        !isModeBypassed && hasUnit
          ? `
      if (!guideLine) {
        guideLine = L.polyline([[lat, lon], [${unitLat}, ${unitLon}]], {
          color: '#64748b',
          dashArray: '5, 8',
          weight: 2
        }).addTo(map);
      } else {
        guideLine.setLatLngs([[lat, lon], [${unitLat}, ${unitLon}]]);
      }
      var bounds = L.latLngBounds([[lat, lon], [${unitLat}, ${unitLon}]]);
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 18 });
      `
          : `
      map.setView([lat, lon], 17);
      `
      }
    }

    ${currentLat !== null && currentLon !== null ? `updatePosition(${currentLat}, ${currentLon}, ${insideGeofence});` : ''}

    window.addEventListener('message', function(ev) {
      if (ev.data && ev.data.type === 'UPDATE_POS') {
        updatePosition(ev.data.lat, ev.data.lon, ev.data.inside);
      }
    });
  </script>
</body>
</html>`;
}

export const PunchPage: React.FC = () => {
  const { user, updateUser } = useAuthStore();
  const empCode = user?.empCode || user?.username || '';
  const compCode = user?.compCode || '';

  const [workMode, setWorkMode] = useState<WorkMode>(() => getPersistedWorkModeForToday(empCode) || 'ONSITE');
  const [activeTab, setActiveTab] = useState<PunchTab>('face');

  // Unit & Shift details
  const [unitLat, setUnitLat] = useState<number>(user?.unitLatitude || 0);
  const [unitLon, setUnitLon] = useState<number>(user?.unitLongitude || 0);
  const [geofenceRadius, setGeofenceRadius] = useState<number>(user?.unitDistance || DEFAULT_GEOFENCE_RADIUS);
  const [unitName, setUnitName] = useState<string>(user?.unitName || '');
  const [unitAddress, setUnitAddress] = useState<string>('');
  const [shiftLabel, setShiftLabel] = useState<string>('');

  // Live GPS state
  const [coords, setCoords] = useState<{ lat: number; lon: number; acc: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsLoading, setGpsLoading] = useState<boolean>(true);
  const [gpsImproving, setGpsImproving] = useState<boolean>(false);
  const [isMapModalOpen, setIsMapModalOpen] = useState<boolean>(false);
  const [resolvedCurrentAddress, setResolvedCurrentAddress] = useState<string>('');

  const compactMapRef = useRef<HTMLIFrameElement | null>(null);
  const modalMapRef = useRef<HTMLIFrameElement | null>(null);
  const gpsWatchRef = useRef<number | null>(null);
  const gpsTimeoutRef = useRef<number | null>(null);

  // Today's punch state (matches IHMS-M shiftPunchState)
  const [shiftPunchState, setShiftPunchState] = useState<{
    hasPunchedIn: boolean;
    hasPunchedOut: boolean;
    inTimeStr: string;
    outTimeStr: string;
    loading: boolean;
  }>({
    hasPunchedIn: false,
    hasPunchedOut: false,
    inTimeStr: '',
    outTimeStr: '',
    loading: true,
  });

  // Live clock
  const [currentTime, setCurrentTime] = useState(() => new Date().toLocaleTimeString());
  useEffect(() => {
    const t = window.setInterval(() => setCurrentTime(new Date().toLocaleTimeString()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Selfie Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [selfieDataUrl, setSelfieDataUrl] = useState<string | null>(null);
  const [selfieRawBase64, setSelfieRawBase64] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  type PermState = 'unknown' | 'granted' | 'prompt' | 'denied';
  const [gpsPermission, setGpsPermission] = useState<PermState>('unknown');
  const [cameraPermission, setCameraPermission] = useState<PermState>('unknown');
  const [showPermissionModal, setShowPermissionModal] = useState(false);
  const [requestingPermissions, setRequestingPermissions] = useState(false);

  const checkPermissions = useCallback(async (openModalIfNeeded = false) => {
    let gpsState: PermState = 'prompt';
    let camState: PermState = 'prompt';

    if (navigator.permissions?.query) {
      try {
        const gRes = await navigator.permissions.query({ name: 'geolocation' });
        gpsState = gRes.state as PermState;
        gRes.onchange = () => {
          setGpsPermission(gRes.state as PermState);
        };
      } catch {
        gpsState = 'prompt';
      }

      try {
        const cRes = await navigator.permissions.query({ name: 'camera' as PermissionName });
        camState = cRes.state as PermState;
        cRes.onchange = () => {
          setCameraPermission(cRes.state as PermState);
        };
      } catch {
        camState = 'prompt';
      }
    }

    setGpsPermission(gpsState);
    setCameraPermission(camState);

    if (openModalIfNeeded && (gpsState !== 'granted' || camState !== 'granted')) {
      setShowPermissionModal(true);
    }
    return { gpsState, camState };
  }, []);

  useEffect(() => {
    checkPermissions(true);
  }, [checkPermissions]);

  const requestGpsAndCameraPermissions = async () => {
    setRequestingPermissions(true);
    let gpsGranted = gpsPermission === 'granted';
    let camGranted = cameraPermission === 'granted';

    if (!gpsGranted && navigator.geolocation) {
      await new Promise<void>((resolve) => {
        navigator.geolocation.getCurrentPosition(
          () => {
            gpsGranted = true;
            setGpsPermission('granted');
            resolve();
          },
          (err) => {
            if (err.code === err.PERMISSION_DENIED) {
              setGpsPermission('denied');
            }
            resolve();
          },
          { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
        );
      });
    }

    if (!camGranted && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
        stream.getTracks().forEach((t) => t.stop());
        camGranted = true;
        setCameraPermission('granted');
      } catch {
        setCameraPermission('denied');
      }
    }

    setRequestingPermissions(false);

    if (gpsGranted && camGranted) {
      setShowPermissionModal(false);
      setFeedback({ type: 'ok', text: 'GPS & Camera permissions enabled!' });
    }
  };

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => {
      setFeedback(null);
    }, feedback.type === 'ok' ? 4000 : 6000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // 1. Sync unit coordinates, radius, shift & site details (same sources as IHMS-M)
  const fetchUnitAndShift = useCallback(async () => {
    if (!empCode) return;

    let gotLiveRadius = false;
    try {
      const mCoordsRes = await apiRequest<any>(
        `/api/mobile/Getunit_Lattitude_Longtitude_Distance/?EMP_CODE=${encodeURIComponent(empCode)}`,
        { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
      );
      if (mCoordsRes.success && mCoordsRes.data) {
        const list = Array.isArray(mCoordsRes.data)
          ? mCoordsRes.data
          : mCoordsRes.data.results || [mCoordsRes.data];
        const cObj = list[0];
        if (cObj) {
          const latVal = parseFloat(
            cObj.UNIT_LATTITUDE || cObj.unit_latitude || cObj.LATTITUDE || cObj.latitude || '0'
          );
          const lonVal = parseFloat(
            cObj.UNIT_LONGTITUDE || cObj.unit_longitude || cObj.LONGTITUDE || cObj.longitude || '0'
          );
          const distVal = parseFloat(
            cObj.UNIT_DISTANCE ||
              cObj.unit_distance ||
              cObj.DISTANCE ||
              cObj.distance ||
              cObj.AREA_METERS ||
              cObj.area_meters ||
              '0'
          );
          const uName = cObj.UNIT_NAME || cObj.unit_name;
          const uAddr = cObj.UNIT_ADDRESS || cObj.unit_address || cObj.ADDRESS || cObj.address;

          if (!isNaN(latVal) && !isNaN(lonVal) && latVal !== 0 && lonVal !== 0) {
            setUnitLat(latVal);
            setUnitLon(lonVal);
          }
          if (!isNaN(distVal) && distVal > 0) {
            setGeofenceRadius(distVal);
            gotLiveRadius = true;
          }
          if (uName && String(uName).trim()) {
            setUnitName(String(uName).trim());
          }
          if (uAddr && String(uAddr).trim()) {
            setUnitAddress(String(uAddr).trim());
          }
        }
      }
    } catch {
      // ignore
    }

    // Fallback to /api/masters/units/
    const targetUnit = (user?.unitCode || user?.unitName || '').trim().toLowerCase();
    try {
      const unitsRes = await apiRequest<any>('/api/masters/units/');
      if (unitsRes.success && unitsRes.data) {
        const uList = Array.isArray(unitsRes.data) ? unitsRes.data : unitsRes.data.results || [];
        const matched =
          uList.find(
            (u: any) =>
              (targetUnit &&
                (String(u.unit_code || '').trim().toLowerCase() === targetUnit ||
                  String(u.unit_name || '').trim().toLowerCase() === targetUnit))
          ) || (uList.length === 1 ? uList[0] : null);

        if (matched) {
          if (matched.unit_name) setUnitName(String(matched.unit_name).trim());
          const area = matched.unit_add1 || matched.unit_add2 || matched.unit_city || '';
          if (area) setUnitAddress(String(area).trim());
          if (matched.area_meters && !gotLiveRadius) {
            const rad = parseFloat(matched.area_meters);
            if (!isNaN(rad) && rad > 0) setGeofenceRadius(rad);
          }
          const uLat = parseFloat(matched.unit_lattitude || '0');
          const uLon = parseFloat(matched.unit_longtitude || '0');
          if (!isNaN(uLat) && !isNaN(uLon) && uLat !== 0 && uLon !== 0) {
            setUnitLat(uLat);
            setUnitLon(uLon);
          }
        }
      }
    } catch {
      // ignore
    }

    // Fetch today's assigned shift timing (non-blocking)
    try {
      const now = new Date();
      const shiftRes = await apiRequest<any>(
        `/api/mobile/GetEmployeeShift/?emp_code=${encodeURIComponent(empCode)}&month=${now.getMonth() + 1}&year=${now.getFullYear()}`,
        { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
      );
      if (shiftRes.success && shiftRes.data) {
        const shiftList: any[] = shiftRes.data.shifts || [];
        const todayInfo = shiftRes.data.today;
        let activeShift =
          todayInfo?.shift_id
            ? shiftList.find((s) => String(s.id) === String(todayInfo.shift_id))
            : null;
        if (!activeShift && shiftList.length > 0) activeShift = shiftList[0];

        const sName = activeShift?.shift_name || todayInfo?.shift_name || '';
        const sFrom = activeShift?.shift_from || todayInfo?.shift_from || '';
        const sTo = activeShift?.shift_to || todayInfo?.shift_to || '';
        if (sFrom && sTo) {
          setShiftLabel(`${sName ? `${sName} • ` : ''}${formatTime12h(sFrom)} - ${formatTime12h(sTo)}`);
        } else if (sName) {
          setShiftLabel(sName);
        }
      }
    } catch {
      // ignore
    }
  }, [empCode, user?.unitCode, user?.unitName]);

  // 2. Fetch Today's Punch Status (matches IHMS-M fetchTodayPunchStatus incl. local date + 12h night shift + 2h cooldown)
  const fetchTodayPunchStatus = useCallback(async () => {
    if (!empCode) return;

    try {
      const logsRes = await apiRequest<any>(
        `/api/attendance/android-logs/?emp_code=${encodeURIComponent(empCode)}`,
        { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
      );

      if (logsRes.success && logsRes.data) {
        const logsList = Array.isArray(logsRes.data) ? logsRes.data : logsRes.data.results || [];
        if (Array.isArray(logsList)) {
          // Resolve real name from punch logs if authStore didn't have it yet
          if (user && (!user.name || user.name === user.username || user.name === user.empCode)) {
            const match =
              logsList.find(
                (l: any) => String(l.emp_code || l.EMP_CODE || '').toLowerCase() === empCode.toLowerCase()
              ) || logsList[0];
            const logName = match?.emp_name || match?.EMP_NAME;
            if (logName && String(logName).trim()) {
              updateUser({ name: String(logName).trim() });
            }
          }

          const now = new Date();
          const todayDash = getLocalYmd(now);
          const todaySlash = getLocalDmy(now);

          const getLogDateStr = (log: any) =>
            String(
              log.date_time ||
                log.Date_Time ||
                log.camera_intime ||
                log.Camera_intime ||
                log.attendances_intime ||
                log.Attendances_intime ||
                log.punch_date ||
                log.in_time ||
                log.date ||
                ''
            ).trim();

          const todayPunch = logsList.find((log: any) => {
            const raw = getLogDateStr(log);
            return raw.startsWith(todayDash) || raw.includes(todaySlash);
          });

          // Night Shift Support: Check for active night shift from yesterday (within last 12 hours)
          let punchToUse = todayPunch;
          if (!todayPunch) {
            const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            const yestDash = getLocalYmd(yesterday);
            const yestSlash = getLocalDmy(yesterday);

            const yestPunch = logsList.find((log: any) => {
              const raw = getLogDateStr(log);
              return raw.startsWith(yestDash) || raw.includes(yestSlash);
            });

            if (yestPunch) {
              const yestIn =
                yestPunch.camera_intime ||
                yestPunch.Camera_intime ||
                yestPunch.attendances_intime ||
                yestPunch.Attendances_intime ||
                yestPunch.in_time;
              const yestOutRaw =
                yestPunch.camera_outtime ||
                yestPunch.Camera_outtime ||
                yestPunch.attendances_outtime ||
                yestPunch.Attendances_outtime ||
                yestPunch.out_time;
              const yestOut = yestOutRaw === '--:--' ? '' : yestOutRaw;
              const yestBaseDate = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate());
              const inD = parseLogTimestamp(yestIn, yestBaseDate);

              if (yestIn && !yestOut) {
                // Ongoing Night Shift: punched IN yesterday evening/night, not yet punched OUT
                if (inD) {
                  const diffHours = (now.getTime() - inD.getTime()) / (1000 * 60 * 60);
                  if (diffHours >= 0 && diffHours < NIGHT_SHIFT_LOOKBACK_HOURS) {
                    punchToUse = yestPunch;
                  }
                } else {
                  punchToUse = yestPunch;
                }
              } else if (yestIn && yestOut) {
                // Night shift already ended: enforce 2-hour cooldown before next Punch IN
                let outD = parseLogTimestamp(yestOut, yestBaseDate);
                if (outD && inD && outD.getTime() < inD.getTime()) {
                  // Out time was after midnight (e.g. 06:00 AM after 08:00 PM IN)
                  outD = new Date(outD.getTime() + 24 * 60 * 60 * 1000);
                }
                if (outD) {
                  const diffSinceOut = (now.getTime() - outD.getTime()) / (1000 * 60 * 60);
                  if (diffSinceOut >= 0 && diffSinceOut < NIGHT_SHIFT_COOLDOWN_HOURS) {
                    punchToUse = yestPunch;
                  }
                }
              }
            }
          }

          if (punchToUse) {
            const rawIn =
              punchToUse.camera_intime ||
              punchToUse.Camera_intime ||
              punchToUse.attendances_intime ||
              punchToUse.Attendances_intime ||
              punchToUse.in_time ||
              '';
            const rawOutRaw =
              punchToUse.camera_outtime ||
              punchToUse.Camera_outtime ||
              punchToUse.attendances_outtime ||
              punchToUse.Attendances_outtime ||
              punchToUse.out_time ||
              '';
            const rawOut = rawOutRaw === '--:--' ? '' : rawOutRaw;

            const rawAddr = String(punchToUse.address || punchToUse.ADDRESS || '').trim().toUpperCase();
            const persistedMode = getPersistedWorkModeForToday(empCode);
            const resolvedMode: WorkMode = rawAddr.startsWith('[WFH]')
              ? 'WFH'
              : rawAddr.startsWith('[OFFSITE]')
              ? 'OFFSITE'
              : rawAddr.startsWith('[ONSITE]')
              ? 'ONSITE'
              : persistedMode || 'ONSITE';
            setWorkMode(resolvedMode);
            persistWorkModeForToday(resolvedMode, empCode);

            setShiftPunchState({
              hasPunchedIn: Boolean(rawIn),
              hasPunchedOut: Boolean(rawOut),
              inTimeStr: formatTime12h(rawIn),
              outTimeStr: formatTime12h(rawOut),
              loading: false,
            });
            return;
          }
        }
      }

      // Fallback only if android-logs request failed
      if (!logsRes.success) {
        const inOutRes = await apiRequest<any>(
          `/api/mobile/GETINOUTTIME/?EMP_CODE=${encodeURIComponent(empCode)}`,
          { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
        );
        if (inOutRes.success && inOutRes.data) {
          const list = Array.isArray(inOutRes.data) ? inOutRes.data : [inOutRes.data];
          const row = list[0];
          if (row) {
            const st = String(row.Status || '').trim().toUpperCase();
            const isActiveIn = st === 'IN';
            const inT = isActiveIn ? formatTime12h(row.IN_TIME || row.InTime || row.in_time) : '';
            const outT = isActiveIn ? formatTime12h(row.OUT_TIME || row.OutTime || row.out_time) : '';
            setShiftPunchState({
              hasPunchedIn: isActiveIn,
              hasPunchedOut: Boolean(outT),
              inTimeStr: inT,
              outTimeStr: outT,
              loading: false,
            });
            return;
          }
        }
      }

      setShiftPunchState({
        hasPunchedIn: false,
        hasPunchedOut: false,
        inTimeStr: '',
        outTimeStr: '',
        loading: false,
      });
    } catch {
      setShiftPunchState((prev) => ({ ...prev, loading: false }));
    }
  }, [empCode, user, updateUser]);

  // 3. Live GPS Acquisition & Refinement (matches IHMS-M: target <=20m, max 15s search, indoor fallback)
  const stopGpsWatch = useCallback(() => {
    if (gpsWatchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(gpsWatchRef.current);
      gpsWatchRef.current = null;
    }
    if (gpsTimeoutRef.current !== null) {
      window.clearTimeout(gpsTimeoutRef.current);
      gpsTimeoutRef.current = null;
    }
  }, []);

  const refreshGpsLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported in this browser.');
      setGpsLoading(false);
      return;
    }

    stopGpsWatch();
    setGpsError(null);
    setGpsImproving(true);
    setCoords((prev) => {
      if (!prev) setGpsLoading(true);
      return prev;
    });

    let bestAcc = Infinity;
    let receivedAny = false;

    const acceptPosition = (pos: GeolocationPosition) => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const acc = Math.round(pos.coords.accuracy || 0);
      receivedAny = true;

      if (acc <= bestAcc || bestAcc === Infinity) {
        bestAcc = acc;
        setCoords({ lat, lon, acc });
        setGpsLoading(false);
        setGpsError(null);
      }

      if (acc > 0 && acc <= PUNCH_TARGET_ACCURACY_M) {
        setGpsImproving(false);
        stopGpsWatch();
      }
    };

    const handleErr = (err: GeolocationPositionError) => {
      if (err.code === 1) {
        // Permission denied
        setGpsLoading(false);
        setGpsImproving(false);
        setGpsError('Location permission denied. Please allow Location access in browser settings.');
        stopGpsWatch();
        return;
      }
      if (!receivedAny && err.code === 3) {
        // Timeout fallback to network/Wi-Fi location (matches IHMS-M line 1321)
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            acceptPosition(pos);
            setGpsImproving(false);
          },
          (fallbackErr) => {
            setGpsLoading(false);
            setGpsImproving(false);
            setGpsError(fallbackErr.message || 'Unable to get GPS location. Please turn ON device Location.');
          },
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 5000 }
        );
      } else if (!receivedAny) {
        setGpsLoading(false);
        setGpsImproving(false);
        setGpsError(err.message || 'GPS unavailable. Please turn ON device Location.');
      }
    };

    // Kickstart high-accuracy GPS immediately in parallel with watchPosition
    navigator.geolocation.getCurrentPosition(acceptPosition, () => {}, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });

    gpsWatchRef.current = navigator.geolocation.watchPosition(acceptPosition, handleErr, {
      enableHighAccuracy: true,
      timeout: PUNCH_GPS_MAX_WAIT_MS,
      maximumAge: 0,
    });

    // Hard stop after 15s (keep best fix acquired so far)
    gpsTimeoutRef.current = window.setTimeout(() => {
      setGpsImproving(false);
      stopGpsWatch();
      if (!receivedAny) {
        navigator.geolocation.getCurrentPosition(
          acceptPosition,
          handleErr,
          { enableHighAccuracy: false, timeout: 8000, maximumAge: 5000 }
        );
      }
    }, PUNCH_GPS_MAX_WAIT_MS);
  }, [stopGpsWatch]);

  // 4. Camera controls (Front camera live selfie only, NO gallery)
  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }, []);

  const startCamera = async () => {
    setCameraError(null);
    setSelfieDataUrl(null);
    setSelfieRawBase64(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access requires HTTPS (or localhost) in Safari/Chrome.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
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
      setCameraError(err?.message || 'Camera permission denied. Please allow camera access.');
    }
  };

  const captureSelfie = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    const vw = video.videoWidth || 640;
    const vh = video.videoHeight || 480;
    const maxDim = 1280;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    canvas.width = Math.round(vw * scale);
    canvas.height = Math.round(vh * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const rawBase64 = dataUrl.replace(/^data:image\/[^;]+;base64,/, '');
    setSelfieDataUrl(dataUrl);
    setSelfieRawBase64(rawBase64);
    stopCamera();
    setActiveTab('map');
  };

  useEffect(() => {
    fetchUnitAndShift();
    fetchTodayPunchStatus();
    refreshGpsLocation();
    return () => {
      stopGpsWatch();
      stopCamera();
    setActiveTab('map');
    };
  }, [fetchUnitAndShift, fetchTodayPunchStatus, refreshGpsLocation, stopGpsWatch, stopCamera]);

  const activeRadius = geofenceRadius || DEFAULT_GEOFENCE_RADIUS;
  const hasUnitCoords = unitLat !== 0 && unitLon !== 0;
  const distanceMeters =
    coords && hasUnitCoords ? haversineMeters(coords.lat, coords.lon, unitLat, unitLon) : null;
  const insideGeofence = distanceMeters !== null && distanceMeters <= activeRadius;
  const isModeBypassed = workMode !== 'ONSITE';
  const canSatisfyLocation = isModeBypassed || insideGeofence;
  const modeLocked = shiftPunchState.hasPunchedIn && !shiftPunchState.hasPunchedOut;

  // Push smooth marker updates to Leaflet iframes
  useEffect(() => {
    if (!coords) return;
    const msg = { type: 'UPDATE_POS', lat: coords.lat, lon: coords.lon, inside: insideGeofence };
    compactMapRef.current?.contentWindow?.postMessage(msg, '*');
    modalMapRef.current?.contentWindow?.postMessage(msg, '*');
  }, [coords, insideGeofence]);

  const compactMapHtml = useMemo(
    () =>
      buildMapHtml({
        isInteractive: false,
        isModeBypassed,
        unitLat,
        unitLon,
        unitName,
        activeRadius,
        insideGeofence,
        currentLat: coords?.lat ?? null,
        currentLon: coords?.lon ?? null,
      }),
    // Rebuild iframe HTML only when unit/mode changes; live coords update via postMessage
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isModeBypassed, unitLat, unitLon, unitName, activeRadius]
  );

  const modalMapHtml = useMemo(
    () =>
      buildMapHtml({
        isInteractive: true,
        isModeBypassed,
        unitLat,
        unitLon,
        unitName,
        activeRadius,
        insideGeofence,
        currentLat: coords?.lat ?? null,
        currentLon: coords?.lon ?? null,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isModeBypassed, unitLat, unitLon, unitName, activeRadius, isMapModalOpen]
  );

  // Reverse geocoding helper for WFH / OFFSITE (matches IHMS-M Nominatim 3s timeout)
  const reverseGeocodeAddress = async (lat: number, lon: number): Promise<string> => {
    if (resolvedCurrentAddress) return resolvedCurrentAddress;
    try {
      const controller = new AbortController();
      const tid = window.setTimeout(() => controller.abort(), 3000);
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`,
        { signal: controller.signal }
      );
      window.clearTimeout(tid);
      if (resp.ok) {
        const json = await resp.json();
        if (json?.display_name) {
          const addr = String(json.display_name).trim().slice(0, 180);
          setResolvedCurrentAddress(addr);
          return addr;
        }
      }
    } catch {
      // ignore timeout/network error
    }
    return '';
  };

  // 5. Submit Punch IN / OUT (full IHMS-M validation + payload)
  const handlePunch = async (type: 'IN' | 'OUT') => {
    setFeedback(null);

    if (gpsPermission !== 'granted' || cameraPermission !== 'granted') {
      const { gpsState, camState } = await checkPermissions(false);
      if (gpsState !== 'granted' || camState !== 'granted') {
        setShowPermissionModal(true);
        return;
      }
    }

    // 0. Shift IN/OUT state checks (IN disabled if already IN; OUT allowed even for RE-PUNCH OUT)
    if (type === 'IN' && shiftPunchState.hasPunchedIn) {
      setFeedback({
        type: 'err',
        text: `Punch IN already recorded at ${shiftPunchState.inTimeStr || 'earlier today'}. Please mark Punch OUT when your shift ends.`,
      });
      return;
    }

    if (type === 'OUT' && !shiftPunchState.hasPunchedIn) {
      setFeedback({
        type: 'err',
        text: 'You have not marked Punch IN for today yet. Please record Punch IN before punching out.',
      });
      return;
    }

    // 1. GPS Lock Check
    if (!coords) {
      setFeedback({
        type: 'err',
        text: 'Waiting for GPS satellite lock. Please allow Location access and tap Refresh GPS.',
      });
      return;
    }

    if (!isModeBypassed && !hasUnitCoords) {
      setFeedback({
        type: 'err',
        text: 'Assigned site coordinates are not configured for your unit. Please contact admin or refresh.',
      });
      return;
    }

    // 2. Weak GPS Accuracy Check (matches IHMS-M: 50m On-Site, 100m WFH/Offsite)
    const maxPunchAccuracy =
      workMode === 'ONSITE' ? MAX_PUNCH_ACCURACY_ONSITE_M : MAX_PUNCH_ACCURACY_OTHER_M;
    if (coords.acc > maxPunchAccuracy) {
      setFeedback({
        type: 'err',
        text: `Weak GPS signal: current accuracy is ±${coords.acc}m (required: ±${maxPunchAccuracy}m). Please move to an open area / near a window and tap Refresh GPS.`,
      });
      return;
    }

    // 3. Geofence Perimeter Check (Bypassed for WFH / OFFSITE)
    if (!isModeBypassed && distanceMeters !== null && distanceMeters > activeRadius) {
      setFeedback({
        type: 'err',
        text: `Outside Geofence Perimeter: You are ${distanceMeters}m away from ${unitName || 'your site'}. You must be within ${activeRadius}m to punch.`,
      });
      return;
    }

    // 4. Live Selfie Check
    if (!selfieDataUrl || !selfieRawBase64) {
      setActiveTab('face');
      setFeedback({
        type: 'err',
        text: 'Live selfie is required. Please capture your front-camera selfie first.',
      });
      return;
    }

    setSubmitting(true);

    try {
      let currentAddrText = '';
      if (isModeBypassed) {
        currentAddrText = await reverseGeocodeAddress(coords.lat, coords.lon);
      }

      let finalAddress = unitName || 'Assigned Site';
      if (workMode === 'WFH') {
        finalAddress = currentAddrText ? `[WFH] ${currentAddrText}` : '[WFH] Work From Home';
      } else if (workMode === 'OFFSITE') {
        finalAddress = currentAddrText ? `[OFFSITE] ${currentAddrText}` : '[OFFSITE] Field / Client Visit';
      }

      const clickType = type === 'IN' ? 'Attendances_cameraintime' : 'Attendances_cameraouttime';
      const devId = getWebDeviceId();

      const corePayload = {
        emp_code: empCode,
        attendances_click: clickType,
        photo_base64: selfieRawBase64,
        unit_unitlatitude: String(unitLat),
        unit_unitlongtitude: String(unitLon),
        unit_emplatitude: String(coords.lat),
        unit_emplongtitude: String(coords.lon),
        unit_distance: String(distanceMeters ?? 0),
        unit_empaddress: String(finalAddress).slice(0, 250),
        comp_code: compCode,
      };

      let res = await apiRequest<any>('/api/attendance/android-punch/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          ...corePayload,
          work_mode: workMode,
          device_id: devId,
        },
      });

      // Fallback for older live backends without work_mode / device_id support
      if (!res.success && res.statusCode === 500) {
        res = await apiRequest<any>('/api/attendance/android-punch/', {
          method: 'POST',
          extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
          body: corePayload,
        });
      }

      if (res.success || res.data?.status === 'ok') {
        const nowStr = formatTime12h(new Date().toTimeString().slice(0, 5));
        persistWorkModeForToday(workMode, empCode);

        if (type === 'IN') {
          setShiftPunchState((prev) => ({
            ...prev,
            hasPunchedIn: true,
            inTimeStr: prev.inTimeStr || nowStr,
          }));
        } else {
          setShiftPunchState((prev) => ({
            ...prev,
            hasPunchedOut: true,
            outTimeStr: nowStr,
          }));
        }

        setFeedback({
          type: 'ok',
          text:
            res.data?.message ||
            (type === 'IN'
              ? 'Shift Punch IN recorded successfully!'
              : 'Shift Punch OUT recorded successfully!'),
        });
        setSelfieDataUrl(null);
        setSelfieRawBase64(null);
        fetchTodayPunchStatus();
      } else {
        setFeedback({
          type: 'err',
          text: res.error || 'Punch submission failed. Please try again.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Could not reach server. Please check your internet connection.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const maxAcc = workMode === 'ONSITE' ? MAX_PUNCH_ACCURACY_ONSITE_M : MAX_PUNCH_ACCURACY_OTHER_M;
  const accuracyOk = coords !== null && coords.acc <= maxAcc;
  const locationReady = coords !== null && accuracyOk && canSatisfyLocation && (isModeBypassed || hasUnitCoords);
  const selfieReady = Boolean(selfieDataUrl && selfieRawBase64);
  const punchReady = locationReady && selfieReady;
  const [refreshingScreen, setRefreshingScreen] = useState(false);
  const [onBreak, setOnBreak] = useState(false);
  const [breakTimeStr, setBreakTimeStr] = useState<string | null>(null);
  const [breakInTimeStr, setBreakInTimeStr] = useState<string | null>(null);
  const [breakOutTimeStr, setBreakOutTimeStr] = useState<string | null>(null);
  const [breakCount, setBreakCount] = useState<number>(0);
  const [breakStartedAtMs, setBreakStartedAtMs] = useState<number | null>(null);
  const [breakElapsed, setBreakElapsed] = useState<string>('00:00');
  const [breakLoading, setBreakLoading] = useState(false);

  useEffect(() => {
    if (!onBreak || !breakStartedAtMs) {
      setBreakElapsed('00:00');
      return;
    }
    const updateTimer = () => {
      const diffSec = Math.max(0, Math.floor((Date.now() - breakStartedAtMs) / 1000));
      const hrs = Math.floor(diffSec / 3600);
      const mins = Math.floor((diffSec % 3600) / 60);
      const secs = diffSec % 60;
      const mm = String(mins).padStart(2, '0');
      const ss = String(secs).padStart(2, '0');
      setBreakElapsed(hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`);
    };
    updateTimer();
    const id = window.setInterval(updateTimer, 1000);
    return () => window.clearInterval(id);
  }, [onBreak, breakStartedAtMs]);

  const fetchBreakStatus = useCallback(async () => {
    if (!empCode) return;
    try {
      const res = await apiRequest<any>('/api/attendance/break-punch/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          emp_code: empCode,
          action: 'STATUS',
          ...(compCode ? { comp_code: compCode } : {}),
        },
      });
      const data = res.data;
      if (res.success && data) {
        setOnBreak(Boolean(data.is_on_break));
        setBreakTimeStr(data.current_break_start || null);
        const starts = Array.isArray(data.break_start) ? data.break_start : [];
        const ends = Array.isArray(data.break_end) ? data.break_end : [];
        const lastStart = starts.length ? starts[starts.length - 1]?.start_time : null;
        const lastEnd = ends.length ? ends[ends.length - 1]?.end_time : null;
        setBreakCount(starts.length);
        setBreakInTimeStr(lastStart || data.current_break_start || null);
        setBreakOutTimeStr(lastEnd || null);
        if (data.is_on_break) {
          const parsed = parseLogTimestamp(data.current_break_start || lastStart, new Date());
          setBreakStartedAtMs(parsed ? parsed.getTime() : Date.now());
        } else {
          setBreakStartedAtMs(null);
        }
      }
    } catch {
      // ignore
    }
  }, [empCode, compCode]);

  useEffect(() => {
    fetchBreakStatus();
  }, [fetchBreakStatus]);

  const handleFullRefresh = useCallback(async () => {
    setRefreshingScreen(true);
    try {
      await Promise.all([fetchUnitAndShift(), fetchTodayPunchStatus(), fetchBreakStatus()]);
      refreshGpsLocation();
    } finally {
      setRefreshingScreen(false);
    }
  }, [fetchUnitAndShift, fetchTodayPunchStatus, fetchBreakStatus, refreshGpsLocation]);

  const handleBreak = async (type: 'IN' | 'OUT') => {
    setFeedback(null);
    if (!shiftPunchState.hasPunchedIn) {
      setFeedback({
        type: 'err',
        text: 'Please mark Punch IN first before starting a break.',
      });
      return;
    }

    setBreakLoading(true);
    try {
      const action = type === 'IN' ? 'BREAK_START' : 'BREAK_END';
      const res = await apiRequest<any>('/api/attendance/break-punch/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          emp_code: empCode,
          action,
          ...(compCode ? { comp_code: compCode } : {}),
        },
      });
      const data = res.data;
      if (res.success && data?.status !== 'error') {
        const nowStr = formatTime12h(new Date().toTimeString().slice(0, 5));
        setOnBreak(typeof data?.is_on_break === 'boolean' ? data.is_on_break : type === 'IN');
        setBreakTimeStr(data?.current_break_start || nowStr);
        if (type === 'IN') {
          setBreakInTimeStr(data?.current_break_start || nowStr);
          setBreakStartedAtMs(Date.now());
          setBreakCount((c) => c + 1);
        } else {
          setBreakOutTimeStr(nowStr);
          setBreakStartedAtMs(null);
        }
        setFeedback({
          type: 'ok',
          text:
            data?.message ||
            (type === 'IN' ? `Break IN recorded at ${nowStr}.` : `Break OUT recorded at ${nowStr}.`),
        });
      } else {
        setFeedback({
          type: 'err',
          text: data?.message || res.error || 'Could not update break status.',
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'err',
        text: err?.message || 'Could not reach server for break punch.',
      });
    } finally {
      setBreakLoading(false);
    }
  };

  return (
    <div style={{ paddingBottom: 28 }}>
      {/* Today's Shift Status & Site Info */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 11, color: '#64748B', fontWeight: 800, letterSpacing: 0.4 }}>
              TODAY&apos;S ATTENDANCE
            </div>
            <div style={{ fontSize: 16, fontWeight: 800, marginTop: 2, color: '#0F172A' }}>
              {shiftPunchState.loading
                ? 'Checking status...'
                : shiftPunchState.hasPunchedOut
                ? 'Shift Completed'
                : shiftPunchState.hasPunchedIn
                ? 'Shift Active (Punched In)'
                : 'Not Punched In Yet'}
            </div>
            {(unitName || shiftLabel) && (
              <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                {unitName ? <span><b>{unitName}</b></span> : null}
                {unitName && shiftLabel ? ' • ' : ''}
                {shiftLabel ? <span>{shiftLabel}</span> : null}
              </div>
            )}
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            <button
              type="button"
              className="mini-btn"
              onClick={handleFullRefresh}
              disabled={refreshingScreen}
              title="Refresh screen"
            >
              <RefreshCw size={12} /> {refreshingScreen ? 'Refreshing...' : 'Refresh'}
            </button>
            <span
              className="badge"
              style={{
                background: shiftPunchState.hasPunchedOut
                  ? '#DBEAFE'
                  : shiftPunchState.hasPunchedIn
                  ? '#DCFCE7'
                  : '#FEF3C7',
                color: shiftPunchState.hasPunchedOut
                  ? '#1D4ED8'
                  : shiftPunchState.hasPunchedIn
                  ? '#15803D'
                  : '#B45309',
              }}
            >
              {shiftPunchState.hasPunchedOut
                ? 'COMPLETED'
                : shiftPunchState.hasPunchedIn
                ? 'ACTIVE'
                : 'PENDING'}
            </span>
            <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700, marginTop: 5, display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
              <Clock size={11} /> {currentTime}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
            marginTop: 12,
            paddingTop: 10,
            borderTop: '1px solid #F1F5F9',
          }}
        >
          <div
            className="time-chip"
            style={{
              background: '#F0FDF4',
              border: '1px solid #BBF7D0',
              color: '#166534',
              justifyContent: 'flex-start',
            }}
          >
            <LogIn size={13} color="#15803D" />
            <span>Punch IN: <b>{shiftPunchState.inTimeStr || '--:--'}</b></span>
          </div>
          <div
            className="time-chip"
            style={{
              background: '#FEF2F2',
              border: '1px solid #FECACA',
              color: '#991B1B',
              justifyContent: 'flex-start',
            }}
          >
            <LogOut size={13} color="#C62828" />
            <span>Punch OUT: <b>{shiftPunchState.outTimeStr || '--:--'}</b></span>
          </div>
          <div
            className="time-chip"
            style={{
              background: '#FFFBEB',
              border: '1px solid #FDE68A',
              color: '#92400E',
              justifyContent: 'flex-start',
            }}
          >
            <Coffee size={13} color="#B45309" />
            <span>Break IN: <b>{breakInTimeStr || '--:--'}</b></span>
          </div>
          <div
            className="time-chip"
            style={{
              background: '#EFF6FF',
              border: '1px solid #BFDBFE',
              color: '#1E40AF',
              justifyContent: 'flex-start',
            }}
          >
            <Clock size={13} color="#1D4ED8" />
            <span>Break OUT: <b>{breakOutTimeStr || '--:--'}</b></span>
          </div>
        </div>

        {/* Break Count & Live Break Timer */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginTop: 10,
            padding: '8px 10px',
            borderRadius: 10,
            background: onBreak ? '#FEF3C7' : '#F8FAFC',
            border: `1px solid ${onBreak ? '#FDE68A' : '#E2E8F0'}`,
            fontSize: 12,
            fontWeight: 700,
            color: onBreak ? '#92400E' : '#475569',
          }}
        >
          <span>Breaks Taken Today: <b>{breakCount}</b></span>
          {onBreak ? (
            <span style={{ color: '#B45309', fontVariantNumeric: 'tabular-nums' }}>
              ⏱ Break Timer: <b>{breakElapsed}</b>
            </span>
          ) : (
            <span style={{ color: '#64748B', fontWeight: 600 }}>Not on break</span>
          )}
        </div>
      </div>

      {/* Work Mode Selector (Locked while shift is active) */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <span className="label" style={{ margin: 0 }}>Work Mode</span>
          {modeLocked && (
            <span style={{ fontSize: 11, fontWeight: 700, color: '#64748B', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Lock size={11} /> Locked during active shift
            </span>
          )}
        </div>
        <div className="pill-row" style={{ marginBottom: 0 }}>
          {(
            [
              { key: 'ONSITE', label: 'On-Site', Icon: Building2 },
              { key: 'WFH', label: 'WFH', Icon: Home },
              { key: 'OFFSITE', label: 'Offsite', Icon: Car },
            ] as const
          ).map(({ key, label, Icon }) => {
            const active = workMode === key;
            return (
              <button
                key={key}
                type="button"
                disabled={modeLocked}
                className={`pill ${active ? 'active' : ''}`}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  opacity: modeLocked && !active ? 0.45 : 1,
                  cursor: modeLocked ? 'not-allowed' : 'pointer',
                }}
                onClick={() => {
                  if (modeLocked) return;
                  setWorkMode(key);
                  persistWorkModeForToday(key, empCode);
                }}
              >
                <Icon size={13} />
                {label}
                {modeLocked && active ? <Lock size={11} /> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Verification Switcher: Photo Verification / Live Location */}
      <div className="pill-row" style={{ marginBottom: 12 }}>
        <button
          type="button"
          className={`pill ${activeTab === 'face' ? 'active' : ''}`}
          onClick={() => setActiveTab('face')}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <Camera size={14} />
          Photo Verification
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 99,
              background: selfieReady ? '#22C55E' : '#F59E0B',
              display: 'inline-block',
            }}
          />
        </button>
        <button
          type="button"
          className={`pill ${activeTab === 'map' ? 'active' : ''}`}
          onClick={() => setActiveTab('map')}
          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}
        >
          <MapPin size={14} />
          Live Location
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: 99,
              background: locationReady ? '#22C55E' : '#F59E0B',
              display: 'inline-block',
            }}
          />
        </button>
      </div>

      {/* TAB 1: Live Location & Geofence Map */}
      {activeTab === 'map' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14 }}>
              <MapPin size={16} color="#C62828" /> Live Tracking Map
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className="mini-btn"
                onClick={() => setIsMapModalOpen(true)}
                title="Expand Map"
              >
                <Maximize2 size={12} /> Full Map
              </button>
              <button
                type="button"
                className="mini-btn"
                onClick={refreshGpsLocation}
                disabled={gpsImproving}
                title="Re-fetch Live GPS Location"
              >
                <RefreshCw
                  size={12}
                  style={gpsImproving || gpsLoading ? { animation: 'spin 1s linear infinite' } : undefined}
                />{' '}
                {gpsImproving || gpsLoading ? 'Fetching GPS...' : 'Refresh GPS'}
              </button>
            </div>
          </div>

          <div className="map-box">
            <iframe
              ref={compactMapRef}
              title="Live Geofence Map"
              srcDoc={compactMapHtml}
              onLoad={() => {
                if (coords) {
                  compactMapRef.current?.contentWindow?.postMessage(
                    { type: 'UPDATE_POS', lat: coords.lat, lon: coords.lon, inside: insideGeofence },
                    '*'
                  );
                }
              }}
              style={{ width: '100%', height: '100%', border: 'none' }}
            />
          </div>

          {/* Geofence Status Line */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '8px 10px',
              borderRadius: 10,
              marginTop: 10,
              background: canSatisfyLocation && (!coords || accuracyOk) ? '#F0FDF4' : '#FEF2F2',
              border: `1px solid ${canSatisfyLocation && (!coords || accuracyOk) ? '#BBF7D0' : '#FECACA'}`,
              fontSize: 12.5,
              fontWeight: 700,
              color: canSatisfyLocation && (!coords || accuracyOk) ? '#15803D' : '#B91C1C',
            }}
          >
            <span
              style={{
                width: 8,
                height: 8,
                borderRadius: 99,
                background: canSatisfyLocation ? '#16A34A' : '#DC2626',
                flexShrink: 0,
              }}
            />
            <span>
              {isModeBypassed
                ? workMode === 'WFH'
                  ? 'Work From Home • Geofence Bypassed'
                  : 'Offsite / Field Visit • Geofence Bypassed'
                : !hasUnitCoords
                ? 'Site coordinates not configured for this unit'
                : distanceMeters === null
                ? 'Calculating distance to site...'
                : insideGeofence
                ? `Inside ${activeRadius}m zone • ${distanceMeters}m away`
                : `Outside ${activeRadius}m zone • ${distanceMeters}m away`}
            </span>
          </div>

          {/* GPS Coordinates & Accuracy Line */}
          {coords ? (
            <div style={{ fontSize: 12, color: '#334155', marginTop: 8, lineHeight: 1.55 }}>
              <div>
                GPS: <b>{coords.lat.toFixed(5)}, {coords.lon.toFixed(5)}</b>
                {gpsImproving ? <span style={{ color: '#B45309', fontWeight: 700 }}> • improving...</span> : null}
              </div>
              <div style={{ color: accuracyOk ? '#15803D' : '#B45309', fontWeight: 700 }}>
                Accuracy: ±{coords.acc}m (Required: ±{maxAcc}m)
                {!accuracyOk ? ' — Move near a window or open area and tap Refresh GPS' : ''}
              </div>
              {unitAddress ? <div style={{ color: '#64748B' }}>Site: {unitAddress}</div> : null}
            </div>
          ) : (
            <div style={{ fontSize: 12.5, color: gpsError ? '#B91C1C' : '#B45309', marginTop: 8, fontWeight: 600 }}>
              {gpsError || 'Acquiring GPS satellite lock...'}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Live Selfie Camera */}
      {activeTab === 'face' && (
        <div className="card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14, marginBottom: 10 }}>
            <Camera size={16} color="#C62828" /> Live Selfie Verification
          </div>

          <div className="camera-box">
            <div className={`face-corner tl ${selfieDataUrl ? 'ok' : ''}`} />
            <div className={`face-corner tr ${selfieDataUrl ? 'ok' : ''}`} />
            <div className={`face-corner bl ${selfieDataUrl ? 'ok' : ''}`} />
            <div className={`face-corner br ${selfieDataUrl ? 'ok' : ''}`} />
            {selfieDataUrl ? (
              <>
                <img src={selfieDataUrl} alt="Captured selfie" />
                <div className="camera-overlay">
                  <div style={{ fontWeight: 800, fontSize: 12 }}>Selfie Captured</div>
                  <div style={{ fontSize: 11, opacity: 0.9 }}>
                    {new Date().toLocaleDateString('en-GB')} {currentTime}
                    {unitName ? ` • ${unitName}` : ''}
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.9 }}>
                    GPS: {coords ? `${coords.lat.toFixed(5)}N, ${coords.lon.toFixed(5)}E` : 'Pending Lock'}
                  </div>
                </div>
              </>
            ) : cameraOpen ? (
              <video ref={videoRef} playsInline muted autoPlay />
            ) : (
              <span style={{ color: '#94A3B8', fontSize: 13, textAlign: 'center', padding: '0 16px' }}>
                Tap &quot;Open Camera&quot; to capture your live front-camera selfie
              </span>
            )}
          </div>

          {cameraError ? (
            <div style={{ color: '#B91C1C', fontSize: 12, marginBottom: 8, fontWeight: 600 }}>
              {cameraError}
            </div>
          ) : null}

          {!cameraOpen ? (
            <button type="button" className="btn btn-outline" onClick={startCamera}>
              <Camera size={16} /> {selfieDataUrl ? 'Retake Selfie' : 'Open Camera'}
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={captureSelfie}>
              <CheckCircle2 size={16} /> Capture Photo
            </button>
          )}
        </div>
      )}

      {/* Readiness & Feedback */}
      <div
        style={{
          fontSize: 12,
          fontWeight: 700,
          color: punchReady ? '#15803D' : '#B45309',
          marginBottom: 8,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
        }}
      >
        {punchReady ? (
          <>
            <CheckCircle2 size={14} /> Ready to punch
          </>
        ) : !locationReady ? (
          <>
            <AlertTriangle size={14} /> {!coords ? 'Waiting for GPS lock' : !accuracyOk ? `GPS accuracy ±${coords.acc}m exceeds ±${maxAcc}m` : 'Outside geofence zone'}
          </>
        ) : (
          <>
            <Camera size={14} /> Selfie pending — open Photo Verification tab
          </>
        )}
      </div>

      {feedback ? (
        <div
          role="status"
          aria-live="polite"
          style={{
            position: 'fixed',
            top: 18,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 9999,
            minWidth: 280,
            maxWidth: 'calc(100vw - 32px)',
            padding: '12px 14px',
            borderRadius: 12,
            background: feedback.type === 'ok' ? '#15803D' : '#B91C1C',
            color: '#FFFFFF',
            fontSize: 13,
            fontWeight: 700,
            boxShadow: '0 10px 25px rgba(15, 23, 42, 0.22)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
          ) : (
            <AlertTriangle size={18} style={{ flexShrink: 0 }} />
          )}
          <span style={{ flex: 1 }}>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss notification"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#FFFFFF',
              cursor: 'pointer',
              padding: 2,
              display: 'flex',
              alignItems: 'center',
              opacity: 0.85,
            }}
          >
            <X size={16} />
          </button>
        </div>
      ) : null}

      {/* Bottom Punch IN / Punch OUT (Supports Re-Punch OUT like IHMS-M) */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 10 }}>
        <button
          type="button"
          className="btn btn-success"
          disabled={submitting || shiftPunchState.hasPunchedIn}
          onClick={() => handlePunch('IN')}
        >
          {submitting && !shiftPunchState.hasPunchedIn ? (
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          ) : (
            <LogIn size={16} />
          )}
          {submitting && !shiftPunchState.hasPunchedIn
            ? 'Saving...'
            : shiftPunchState.hasPunchedIn
            ? 'PUNCHED IN'
            : 'PUNCH IN'}
        </button>

        <button
          type="button"
          className="btn btn-primary"
          disabled={submitting || !shiftPunchState.hasPunchedIn}
          onClick={() => handlePunch('OUT')}
        >
          {submitting && shiftPunchState.hasPunchedIn ? (
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          ) : (
            <LogOut size={16} />
          )}
          {submitting && shiftPunchState.hasPunchedIn
            ? 'Saving...'
            : shiftPunchState.hasPunchedOut
            ? 'RE-PUNCH OUT'
            : 'PUNCH OUT'}
        </button>
      </div>

      {/* Break IN / Break OUT */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 24 }}>
        <button
          type="button"
          className="btn"
          style={{
            background: onBreak ? '#FEF3C7' : '#F1F5F9',
            color: onBreak ? '#B45309' : '#0F172A',
            border: '1px solid #CBD5E1',
          }}
          disabled={breakLoading || !shiftPunchState.hasPunchedIn || onBreak}
          onClick={() => handleBreak('IN')}
        >
          {breakLoading && !onBreak ? (
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          ) : (
            <Coffee size={16} />
          )}
          {breakLoading && !onBreak
            ? 'Saving...'
            : onBreak
            ? `ON BREAK${breakTimeStr ? ` (${breakTimeStr})` : ''}`
            : 'BREAK IN'}
        </button>

        <button
          type="button"
          className="btn"
          style={{
            background: '#F1F5F9',
            color: '#0F172A',
            border: '1px solid #CBD5E1',
          }}
          disabled={breakLoading || !shiftPunchState.hasPunchedIn || !onBreak}
          onClick={() => handleBreak('OUT')}
        >
          {breakLoading && onBreak ? (
            <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} />
          ) : (
            <Clock size={16} />
          )}
          {breakLoading && onBreak ? 'Saving...' : 'BREAK OUT'}
        </button>
      </div>

      {/* Fullscreen Interactive Map Modal */}
      {isMapModalOpen && (
        <div className="map-modal-backdrop">
          <div className="map-modal-header">
            <div>
              <div style={{ fontWeight: 800, fontSize: 15 }}>Live Location Radar</div>
              <div style={{ fontSize: 11.5, color: '#64748B' }}>
                Pinch to zoom • Drag to explore
              </div>
            </div>
            <button
              type="button"
              className="mini-btn"
              onClick={() => setIsMapModalOpen(false)}
              aria-label="Close Map"
              style={{
                flexShrink: 0,
                background: '#FEE2E2',
                color: '#B91C1C',
                borderColor: '#FECACA',
                fontWeight: 700,
              }}
            >
              <X size={16} /> Close
            </button>
          </div>
          <div style={{ flex: 1, minHeight: 0, position: 'relative', zIndex: 1 }}>
            <iframe
              ref={modalMapRef}
              title="Fullscreen Geofence Map"
              srcDoc={modalMapHtml}
              onLoad={() => {
                if (coords) {
                  modalMapRef.current?.contentWindow?.postMessage(
                    { type: 'UPDATE_POS', lat: coords.lat, lon: coords.lon, inside: insideGeofence },
                    '*'
                  );
                }
              }}
              style={{ width: '100%', height: '100%', border: 'none' }}
            />
          </div>
          <div className="map-modal-footer">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: 13 }}>
                {isModeBypassed
                  ? workMode === 'WFH'
                    ? 'Work From Home Mode'
                    : 'Offsite / Field Visit Mode'
                  : insideGeofence
                  ? `Inside Geofence (${distanceMeters ?? '...'}m)`
                  : `Outside Geofence (${distanceMeters ?? '...'}m)`}
              </div>
              <div style={{ fontSize: 11.5, color: '#64748B' }}>
                {unitName ? `${unitName} • ` : ''}
                GPS: {coords ? `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}` : '--'}
              </div>
            </div>
            <button
              type="button"
              className="mini-btn"
              onClick={refreshGpsLocation}
              disabled={gpsImproving}
              title="Re-fetch Live GPS Location"
            >
              <RefreshCw
                size={13}
                style={gpsImproving || gpsLoading ? { animation: 'spin 1s linear infinite' } : undefined}
              />{' '}
              {gpsImproving || gpsLoading ? 'Fetching GPS...' : 'Refresh GPS'}
            </button>
          </div>
        </div>
      )}

      {/* GPS & Camera Permission Modal */}
      {showPermissionModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9998,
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
              maxWidth: 400,
              background: '#FFFFFF',
              borderRadius: 18,
              padding: 20,
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ fontWeight: 800, fontSize: 16, color: '#0F172A' }}>
                Allow GPS &amp; Camera
              </div>
              <button
                type="button"
                onClick={() => setShowPermissionModal(false)}
                aria-label="Close Permission Modal"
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

            <p style={{ fontSize: 13, color: '#475569', marginBottom: 14, lineHeight: 1.45 }}>
              Attendance punch ke liye <strong>Location (GPS)</strong> aur <strong>Camera (Selfie)</strong> permission allow karna zaroori hai.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: gpsPermission === 'granted' ? '#DCFCE7' : gpsPermission === 'denied' ? '#FEE2E2' : '#FEF3C7',
                  color: gpsPermission === 'granted' ? '#15803D' : gpsPermission === 'denied' ? '#B91C1C' : '#B45309',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <MapPin size={16} /> Location (GPS)
                </span>
                <span>
                  {gpsPermission === 'granted'
                    ? 'Allowed'
                    : gpsPermission === 'denied'
                    ? 'Blocked (Enable in Browser)'
                    : 'Required'}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 12,
                  background: cameraPermission === 'granted' ? '#DCFCE7' : cameraPermission === 'denied' ? '#FEE2E2' : '#FEF3C7',
                  color: cameraPermission === 'granted' ? '#15803D' : cameraPermission === 'denied' ? '#B91C1C' : '#B45309',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Camera size={16} /> Camera (Selfie)
                </span>
                <span>
                  {cameraPermission === 'granted'
                    ? 'Allowed'
                    : cameraPermission === 'denied'
                    ? 'Blocked (Enable in Browser)'
                    : 'Required'}
                </span>
              </div>
            </div>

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
                onClick={() => setShowPermissionModal(false)}
                disabled={requestingPermissions}
              >
                Later
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 2 }}
                onClick={requestGpsAndCameraPermissions}
                disabled={requestingPermissions}
              >
                {requestingPermissions ? (
                  <>
                    <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> Allowing...
                  </>
                ) : (
                  'Allow GPS & Camera'
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
