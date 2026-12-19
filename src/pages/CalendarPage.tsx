import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { ANDROID_API_KEY, API_BASE_URL, apiRequest } from '../api/client';
import { useAuthStore } from '../store/authStore';

type DayStatus =
  | 'PRESENT'
  | 'HALF_DAY'
  | 'ABSENT'
  | 'LEAVE'
  | 'WEEKLY_OFF'
  | 'HOLIDAY'
  | 'UPCOMING';

interface DayAttendance {
  date: string;
  day: number;
  status: DayStatus;
  inTime?: string;
  outTime?: string;
  totalHours?: string;
  inImageUrl?: string;
  outImageUrl?: string;
  distance?: string;
  address?: string;
  holidayName?: string;
  shiftName?: string;
  reason?: string;
  warning?: string;
  lateNoInWeek?: number;
}

interface BreakRecord {
  breakNo: number;
  startTime: string;
  endTime: string;
  durationMins: number;
  isActive: boolean;
}

const STATUS_META: Record<
  DayStatus,
  { label: string; short: string; color: string; bg: string }
> = {
  PRESENT: { label: 'Present', short: 'P', color: '#15803D', bg: '#DCFCE7' },
  HALF_DAY: { label: 'Half Day', short: 'HD', color: '#B45309', bg: '#FEF3C7' },
  ABSENT: { label: 'Absent', short: 'A', color: '#B91C1C', bg: '#FEE2E2' },
  LEAVE: { label: 'Paid Leave', short: 'PL', color: '#6D28D9', bg: '#EDE9FE' },
  WEEKLY_OFF: { label: 'Week Off', short: 'WO', color: '#1D4ED8', bg: '#DBEAFE' },
  HOLIDAY: { label: 'Holiday', short: 'PH', color: '#0F766E', bg: '#CCFBF1' },
  UPCOMING: { label: 'Upcoming', short: '—', color: '#64748B', bg: '#F1F5F9' },
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseDateKey(rawStr: string): string {
  if (!rawStr) return '';
  const s = String(rawStr).trim();
  if (s.includes('/')) {
    const parts = s.split(' ')[0].split('/');
    if (parts.length >= 3) {
      if (parts[2].length === 4) {
        return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
      } else if (parts[0].length === 4) {
        return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
      }
    }
  }
  if (s.includes('-')) {
    const datePart = s.split(/[ T]/)[0];
    const parts = datePart.split('-');
    if (parts.length >= 3) {
      return `${parts[0]}-${parts[1].padStart(2, '0')}-${parts[2].padStart(2, '0')}`;
    }
  }
  return s.substring(0, 10);
}

function formatTime12(rawStr: string): string {
  if (!rawStr) return '';
  const s = String(rawStr).trim();
  const hasPM = /\bPM\b/i.test(s);
  const hasAM = /\bAM\b/i.test(s);
  const timeMatch = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (timeMatch) {
    let hh = parseInt(timeMatch[1], 10);
    const mm = timeMatch[2];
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
  return s.substring(0, 5);
}

function parseDateTime(rawStr: string): Date | null {
  if (!rawStr) return null;
  const s = String(rawStr).trim();
  if (s.includes('/')) {
    const parts = s.split(' ');
    const dateParts = parts[0].split('/');
    if (dateParts.length >= 3) {
      let d = parseInt(dateParts[0], 10);
      const m = parseInt(dateParts[1], 10) - 1;
      let y = parseInt(dateParts[2], 10);
      if (dateParts[0].length === 4) {
        y = parseInt(dateParts[0], 10);
        d = parseInt(dateParts[2], 10);
      }
      let hh = 0;
      let mm = 0;
      let ss = 0;
      if (parts.length > 1) {
        const timeMatch = parts.slice(1).join(' ').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (timeMatch) {
          hh = parseInt(timeMatch[1], 10);
          mm = parseInt(timeMatch[2], 10);
          ss = timeMatch[3] ? parseInt(timeMatch[3], 10) : 0;
          const hasPM = /\bPM\b/i.test(s);
          const hasAM = /\bAM\b/i.test(s);
          if (hasPM && hh < 12) hh += 12;
          if (hasAM && hh === 12) hh = 0;
        }
      }
      const dt = new Date(y, m, d, hh, mm, ss);
      return isNaN(dt.getTime()) ? null : dt;
    }
  }
  const d = new Date(s.replace(' ', 'T'));
  return isNaN(d.getTime()) ? null : d;
}

function parseDojDate(rawStr?: string | null): Date | null {
  if (!rawStr) return null;
  const s = String(rawStr).trim();
  if (!s || s === '—' || s === '-' || s.toLowerCase() === 'null') return null;

  if (s.includes('/') || (s.includes('-') && s.split('-')[0].length <= 2)) {
    const delimiter = s.includes('/') ? '/' : '-';
    const parts = s.split(' ')[0].split('T')[0].split(delimiter);
    if (parts.length >= 3) {
      const d = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const y = parseInt(parts[2], 10);
      if (!isNaN(d) && !isNaN(m) && !isNaN(y) && y > 1900) {
        return new Date(y, m, d);
      }
    }
  }

  if (s.includes('-')) {
    const parts = s.split(/[ T]/)[0].split('-');
    if (parts.length >= 3 && parts[0].length === 4) {
      const y = parseInt(parts[0], 10);
      const m = parseInt(parts[1], 10) - 1;
      const d = parseInt(parts[2], 10);
      if (!isNaN(d) && !isNaN(m) && !isNaN(y) && y > 1900) {
        return new Date(y, m, d);
      }
    }
  }

  const parsed = new Date(s);
  return isNaN(parsed.getTime())
    ? null
    : new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function formatDuration(totalMins: number): string {
  const mins = Math.max(0, Math.round(totalMins));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function resolveImgUrl(path?: string): string {
  if (!path) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${clean}`;
}

export const CalendarPage: React.FC = () => {
  const { user } = useAuthStore();
  const empCode = user?.empCode || user?.username || '';
  const unitCode = (user as any)?.scope?.unit_code || (user as any)?.unitCode || (user as any)?.unit_code || '';
  const compCode = (user as any)?.companyId || (user as any)?.comp_code || '';

  const now = new Date();
  const todayYear = now.getFullYear();
  const todayMonth = now.getMonth();
  const todayDay = now.getDate();

  const [selectedYear, setSelectedYear] = useState(todayYear);
  const [selectedMonth, setSelectedMonth] = useState(todayMonth);
  const [activeTab, setActiveTab] = useState<'calendar' | 'break'>('calendar');

  const [days, setDays] = useState<DayAttendance[]>([]);
  const [selectedDay, setSelectedDay] = useState<DayAttendance | null>(null);
  const [breakRecords, setBreakRecords] = useState<BreakRecord[]>([]);
  const [totalBreakMins, setTotalBreakMins] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [joiningDateStr, setJoiningDateStr] = useState<string>((user as any)?.joiningDate || '');
  const [toast, setToast] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string } | null>(null);

  const showToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const [policyInfo, setPolicyInfo] = useState<{
    policyName: string;
    workingHours: number;
    shortHours: number;
    weekOffLabel: string;
  }>({
    policyName: 'Standard 8-Hour Shift',
    workingHours: 8,
    shortHours: 4,
    weekOffLabel: 'Sun',
  });

  const monthName = useMemo(
    () => new Date(selectedYear, selectedMonth, 1).toLocaleString('default', { month: 'long', year: 'numeric' }),
    [selectedYear, selectedMonth]
  );
  const daysInMonth = useMemo(() => new Date(selectedYear, selectedMonth + 1, 0).getDate(), [selectedYear, selectedMonth]);
  const firstDayOfWeek = useMemo(() => new Date(selectedYear, selectedMonth, 1).getDay(), [selectedYear, selectedMonth]);

  const handlePrevMonth = () => {
    if (selectedMonth === 0) {
      setSelectedMonth(11);
      setSelectedYear((y) => y - 1);
    } else {
      setSelectedMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (selectedMonth === 11) {
      setSelectedMonth(0);
      setSelectedYear((y) => y + 1);
    } else {
      setSelectedMonth((m) => m + 1);
    }
  };

  const loadCalendarData = useCallback(async (isManualRefresh = false) => {
    if (!empCode) {
      showToast('error', 'Employee code not found. Please log in again.');
      setLoading(false);
      return;
    }
    if (isManualRefresh) setRefreshing(true);
    else setLoading(true);

    let workingThreshold = 8.0;
    let shortThreshold = 4.0;
    let polName = 'Standard 8-Hour Shift';
    let lateInThreshold: number | null = null;
    let earlyInThreshold: number | null = null;
    let weekOffDays: number[] = [0];
    let weekOffLabel = 'Sun';
    let defaultShiftInHour: number | null = null;
    const shiftInHourByDay: Record<number, number> = {};

    const DAY_NAME_TO_INDEX: Record<string, number> = {
      sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, tues: 2,
      wednesday: 3, wed: 3, thursday: 4, thu: 4, thur: 4, thurs: 4,
      friday: 5, fri: 5, saturday: 6, sat: 6,
    };
    const DAY_INDEX_TO_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const parseShiftInHour = (shiftFrom?: string): number | null => {
      if (!shiftFrom) return null;
      const match = shiftFrom.trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
      if (!match) return null;
      let hh = parseInt(match[1], 10);
      const mm = parseInt(match[2], 10);
      const meridiem = match[3]?.toUpperCase();
      if (meridiem === 'PM' && hh < 12) hh += 12;
      if (meridiem === 'AM' && hh === 12) hh = 0;
      return isNaN(hh) || isNaN(mm) ? null : hh + mm / 60;
    };

    const selMonthStr = String(selectedMonth + 1).padStart(2, '0');
    const lastDayStr = String(new Date(selectedYear, selectedMonth + 1, 0).getDate()).padStart(2, '0');
    const androidHeaders = { 'X-API-Key': ANDROID_API_KEY };

    // 0. DOJ if missing
    let activeJoiningDate = joiningDateStr || (user as any)?.joiningDate || '';
    if (!activeJoiningDate) {
      const udRes = await apiRequest<any>(`/api/mobile/GetUserDetails/?userName=${encodeURIComponent(empCode)}`);
      if (udRes.success && udRes.data) {
        const uList = Array.isArray(udRes.data) ? udRes.data : [udRes.data];
        if (uList[0]?.JOINING_DATE) {
          activeJoiningDate = uList[0].JOINING_DATE;
          setJoiningDateStr(activeJoiningDate);
        }
      }
    }

    // 1. Parallel fetch all required APIs
    const [
      policyRes,
      shiftRes,
      breakRes,
      proRes,
      holidayRes,
      logsRes,
      portalRes,
      dayStatusRes,
      leaveRes,
    ] = await Promise.all([
      apiRequest<any>(`/api/mobile/GetPolicyDetails/?emp_code=${encodeURIComponent(empCode)}`).catch(() => null),
      apiRequest<any>(
        `/api/mobile/GetEmployeeShift/?emp_code=${encodeURIComponent(empCode)}&month=${selectedMonth + 1}&year=${selectedYear}`
      ).catch(() => null),
      apiRequest<any>(
        `/api/attendance/break-punch/?emp_code=${encodeURIComponent(empCode)}${compCode ? `&comp_code=${encodeURIComponent(compCode)}` : ''}`,
        { extraHeaders: androidHeaders }
      ).catch(() => null),
      apiRequest<any>(
        `/api/payroll/staff-salary-details/pro_list/?unit_code=${encodeURIComponent(unitCode)}&emp_code=${encodeURIComponent(empCode)}&month=${selectedMonth + 1}&year=${selectedYear}`
      ).catch(() => null),
      apiRequest<any>(`/api/masters/holidays/`).catch(() => null),
      apiRequest<any>(`/api/attendance/android-logs/?emp_code=${encodeURIComponent(empCode)}`, {
        extraHeaders: androidHeaders,
      }).catch(() => null),
      apiRequest<any>(
        `/api/attendance/android-logs-portal/attendance-logs/?from_date=01/${selMonthStr}/${selectedYear}&to_date=${lastDayStr}/${selMonthStr}/${selectedYear}&state_name=ALL&unit_code=ALL&client_code=ALL`
      ).catch(() => null),
      apiRequest<any>(
        `/api/attendance/day-status/?date=${selectedYear}-${selMonthStr}-01&to=${selectedYear}-${selMonthStr}-${lastDayStr}&emp_code=${encodeURIComponent(empCode)}`
      ).catch(() => null),
      apiRequest<any>(`/api/leave/applications/?page_size=all`).catch(() => null),
    ]);

    // Parse break records
    if (breakRes?.success && breakRes.data) {
      const bd = breakRes.data;
      const starts = Array.isArray(bd.break_start) ? bd.break_start : [];
      const ends = Array.isArray(bd.break_end) ? bd.break_end : [];
      const parsedBreaks: BreakRecord[] = [];
      let sumMins = 0;

      starts.forEach((st: any, idx: number) => {
        const bNo = st.break_no ?? idx + 1;
        const matchingEnd = ends.find((en: any) => (en.break_no ?? -1) === bNo) || ends[idx];
        const rawStart = String(st.start_time || '').trim();
        const rawEnd = matchingEnd ? String(matchingEnd.end_time || '').trim() : '';

        let mins = 0;
        if (rawStart && rawEnd) {
          const toMins = (t: string) => {
            const m = t.match(/(\d{1,2}):(\d{2})/);
            if (!m) return null;
            let hh = parseInt(m[1], 10);
            const mm = parseInt(m[2], 10);
            if (/PM/i.test(t) && hh < 12) hh += 12;
            if (/AM/i.test(t) && hh === 12) hh = 0;
            return hh * 60 + mm;
          };
          const sM = toMins(rawStart);
          const eM = toMins(rawEnd);
          if (sM !== null && eM !== null) {
            mins = eM >= sM ? eM - sM : 24 * 60 - sM + eM;
          }
        }
        sumMins += mins;
        parsedBreaks.push({
          breakNo: bNo,
          startTime: rawStart ? formatTime12(rawStart) : '—',
          endTime: rawEnd ? formatTime12(rawEnd) : 'Active',
          durationMins: mins,
          isActive: !rawEnd,
        });
      });

      setBreakRecords(parsedBreaks);
      setTotalBreakMins(sumMins);
    } else {
      setBreakRecords([]);
      setTotalBreakMins(0);
    }

    // Parse shift
    if (shiftRes?.success && shiftRes.data) {
      const sData = shiftRes.data;
      if (Array.isArray(sData.days)) {
        for (const item of sData.days) {
          const parsed = parseShiftInHour(item.shift_from);
          if (parsed !== null && typeof item.day === 'number') {
            shiftInHourByDay[item.day] = parsed;
          }
        }
      }
      defaultShiftInHour =
        parseShiftInHour(sData.today?.shift_from) ??
        parseShiftInHour(sData.shifts?.[0]?.shift_from) ??
        null;
    }

    // Parse policy
    if (policyRes?.success && policyRes.data) {
      const pRaw = Array.isArray(policyRes.data) ? policyRes.data[0] : policyRes.data;
      if (pRaw) {
        workingThreshold = Number(pRaw.working_hours) || 8.0;
        shortThreshold = Number(pRaw.short_hours) || 4.0;
        polName = pRaw.policy_name || polName;
        if (pRaw.late_in !== undefined && pRaw.late_in !== null && String(pRaw.late_in).trim() !== '') {
          const n = Number(pRaw.late_in);
          if (Number.isFinite(n)) lateInThreshold = n;
        }
        if (pRaw.early_in !== undefined && pRaw.early_in !== null && String(pRaw.early_in).trim() !== '') {
          const n = Number(pRaw.early_in);
          if (Number.isFinite(n)) earlyInThreshold = n;
        }
        const rawWeakOff = String(pRaw.weak_off || '').trim();
        if (rawWeakOff) {
          const parsedDays = rawWeakOff
            .split(/[,/;]+/)
            .map((tok) => tok.trim().toLowerCase())
            .filter(Boolean)
            .map((tok) => {
              if (tok in DAY_NAME_TO_INDEX) return DAY_NAME_TO_INDEX[tok];
              const num = Number(tok);
              return Number.isInteger(num) && num >= 0 && num <= 6 ? num : -1;
            })
            .filter((n) => n >= 0 && n <= 6);
          if (parsedDays.length > 0) {
            weekOffDays = Array.from(new Set(parsedDays));
            weekOffLabel = weekOffDays.map((idx) => DAY_INDEX_TO_SHORT[idx]).join('/');
          }
        }
        setPolicyInfo({
          policyName: polName,
          workingHours: workingThreshold,
          shortHours: shortThreshold,
          weekOffLabel,
        });
      }
    }

    // Approved salary muster match for past months
    let matchedApproved: any = undefined;
    if (proRes?.success && Array.isArray(proRes.data)) {
      matchedApproved = proRes.data.find(
        (r: any) =>
          String(r.emp_code || '').trim().toLowerCase() === empCode.trim().toLowerCase() &&
          Number(r.month) === selectedMonth + 1 &&
          Number(r.year) === selectedYear
      );
    }

    // Parse holidays
    const sqlHolidays: Record<string, string> = {};
    if (holidayRes?.success && holidayRes.data) {
      const hList = Array.isArray(holidayRes.data.results)
        ? holidayRes.data.results
        : Array.isArray(holidayRes.data)
        ? holidayRes.data
        : [];
      hList.forEach((h: any) => {
        if (h.holiday_date) {
          const key = parseDateKey(h.holiday_date);
          if (key) sqlHolidays[key] = h.occassion || h.holiday_name || 'Paid Holiday';
        }
      });
    }

    // Parse punch logs
    const dayPunches: Record<
      string,
      {
        inTimes: string[];
        outTimes: string[];
        inImages: string[];
        outImages: string[];
        distances: string[];
        addresses: string[];
      }
    > = {};

    const addPunchRow = (log: any, unshiftImg = false) => {
      const rawDt = log.date_time || log.Date_Time || log.attendances_intime || log.attendances_outtime;
      if (!rawDt) return;
      const dateKey = parseDateKey(rawDt);
      if (!dateKey) return;
      if (!dayPunches[dateKey]) {
        dayPunches[dateKey] = {
          inTimes: [],
          outTimes: [],
          inImages: [],
          outImages: [],
          distances: [],
          addresses: [],
        };
      }
      const p = dayPunches[dateKey];
      const rawIn = log.camera_intime || log.Camera_intime || log.attendances_intime;
      const rawOut = log.camera_outtime || log.Camera_outtime || log.attendances_outtime;
      if (rawIn && !p.inTimes.includes(String(rawIn))) p.inTimes.push(String(rawIn));
      if (rawOut && !p.outTimes.includes(String(rawOut))) p.outTimes.push(String(rawOut));

      const imgInName =
        log.Camera_intime_images ||
        log.camera_intime_images ||
        log.attendances_intime_images ||
        log.Attendances_intime_images ||
        '';
      const inImg =
        log.intime_image_url ||
        (imgInName ? (imgInName.startsWith('http') ? imgInName : `/media/attendance_images/${imgInName.replace(/^\/+/, '')}`) : '');
      const imgOutName =
        log.Camera_outtime_images ||
        log.camera_outtime_images ||
        log.attendances_outtime_images ||
        log.Attendances_outtime_images ||
        '';
      const outImg =
        log.outtime_image_url ||
        (imgOutName ? (imgOutName.startsWith('http') ? imgOutName : `/media/attendance_images/${imgOutName.replace(/^\/+/, '')}`) : '');

      if (inImg && !p.inImages.includes(inImg)) {
        if (unshiftImg) p.inImages.unshift(inImg);
        else p.inImages.push(inImg);
      }
      if (outImg && !p.outImages.includes(outImg)) {
        if (unshiftImg) p.outImages.unshift(outImg);
        else p.outImages.push(outImg);
      }
      if (log.distances) p.distances.push(String(log.distances));
      if (log.address) p.addresses.push(String(log.address));
    };

    if (logsRes?.success && logsRes.data) {
      const list = Array.isArray(logsRes.data) ? logsRes.data : logsRes.data.results || [];
      list.forEach((row: any) => addPunchRow(row, false));
    }

    if (portalRes?.success && portalRes.data) {
      const list = Array.isArray(portalRes.data) ? portalRes.data : portalRes.data.results || [];
      list.forEach((row: any) => {
        if (String(row.emp_code || '').trim().toLowerCase() === empCode.trim().toLowerCase()) {
          addPunchRow(row, true);
        }
      });
    }

    // Parse server day-status
    const dayStatusMap: Record<string, any> = {};
    if (dayStatusRes?.success && dayStatusRes.data) {
      const dsRows = Array.isArray(dayStatusRes.data)
        ? dayStatusRes.data
        : dayStatusRes.data.results || [];
      dsRows.forEach((row: any) => {
        const key = String(row.att_date || row.date || '').slice(0, 10);
        if (key) dayStatusMap[key] = row;
      });
    }

    // Parse approved leaves
    const paidLeaveDates: Record<string, string> = {};
    const unpaidLeaveDates: Record<string, string> = {};
    if (leaveRes?.success && leaveRes.data) {
      const lvList: any[] = Array.isArray(leaveRes.data) ? leaveRes.data : leaveRes.data.results || [];
      const cleanEmp = empCode.trim().toUpperCase();
      lvList.forEach((lv: any) => {
        if (String(lv.emp_code || '').trim().toUpperCase() !== cleanEmp) return;
        if (String(lv.leave_status || '').trim().toLowerCase() !== 'approved') return;
        if (!lv.from_date || !lv.to_date) return;
        const balAtApply = parseFloat(String(lv.max_no_of_leave ?? '0'));
        const isPaid = !isNaN(balAtApply) && balAtApply > 0;
        const lType = String(lv.leave_type || 'Leave').trim();
        const start = new Date(lv.from_date);
        const end = new Date(lv.to_date);
        if (isNaN(start.getTime()) || isNaN(end.getTime())) return;
        for (let dt = new Date(start); dt <= end; dt.setDate(dt.getDate() + 1)) {
          const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
          if (isPaid) paidLeaveDates[key] = lType;
          else unpaidLeaveDates[key] = lType;
        }
      });
    }

    // Build day-by-day array
    const isCurrentMonth = selectedYear === todayYear && selectedMonth === todayMonth;
    const dojDate = parseDojDate(activeJoiningDate);
    const dojMidnight = dojDate
      ? new Date(dojDate.getFullYear(), dojDate.getMonth(), dojDate.getDate(), 0, 0, 0).getTime()
      : null;
    const count = new Date(selectedYear, selectedMonth + 1, 0).getDate();
    const calculatedDays: DayAttendance[] = [];

    for (let i = 1; i <= count; i++) {
      const d = new Date(selectedYear, selectedMonth, i);
      const isWeeklyOff = weekOffDays.includes(d.getDay());
      const dayShiftInHour = shiftInHourByDay[i] ?? defaultShiftInHour;
      const isToday = selectedYear === todayYear && selectedMonth === todayMonth && i === todayDay;
      const isPast =
        selectedYear < todayYear ||
        (selectedYear === todayYear && selectedMonth < todayMonth) ||
        (selectedYear === todayYear && selectedMonth === todayMonth && i < todayDay);

      const dateStr = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      const group = dayPunches[dateStr];
      const gazettedName = sqlHolidays[dateStr] || undefined;
      const currentDayMid = new Date(selectedYear, selectedMonth, i, 12, 0, 0).getTime();
      const isBeforeJoining = dojMidnight ? currentDayMid < dojMidnight : false;

      let status: DayStatus = 'ABSENT';
      let inTime: string | undefined;
      let outTime: string | undefined;
      let totalHours: string | undefined;
      let inImageUrl: string | undefined;
      let outImageUrl: string | undefined;
      let distance: string | undefined;
      let address: string | undefined;
      let holidayName: string | undefined = gazettedName;

      if (isBeforeJoining) {
        status = 'UPCOMING';
        inTime = '—';
        outTime = '—';
        totalHours = 'Before Joining';
        holidayName = undefined;
      } else if (group && (group.inTimes.length > 0 || group.outTimes.length > 0)) {
        let dtIn: Date | null = null;
        let dtOut: Date | null = null;
        if (group.inTimes.length > 0) {
          const sortedIn = [...group.inTimes].sort(
            (a, b) => (parseDateTime(a)?.getTime() || 0) - (parseDateTime(b)?.getTime() || 0)
          );
          inTime = formatTime12(sortedIn[0]);
          dtIn = parseDateTime(sortedIn[0]);
        }
        if (group.outTimes.length > 0) {
          const sortedOut = [...group.outTimes].sort(
            (a, b) => (parseDateTime(a)?.getTime() || 0) - (parseDateTime(b)?.getTime() || 0)
          );
          outTime = formatTime12(sortedOut[sortedOut.length - 1]);
          dtOut = parseDateTime(sortedOut[sortedOut.length - 1]);
        }
        if (group.inImages.length > 0) inImageUrl = group.inImages[0];
        if (group.outImages.length > 0) outImageUrl = group.outImages[0];
        if (group.distances.length > 0) distance = group.distances[0];
        if (group.addresses.length > 0) address = group.addresses[0];

        if (dtIn && dtOut) {
          const diffHours = (dtOut.getTime() - dtIn.getTime()) / (1000 * 60 * 60);
          totalHours = gazettedName
            ? `${Math.max(0, diffHours).toFixed(1)} hrs (Holiday Duty)`
            : `${Math.max(0, diffHours).toFixed(1)} hrs`;

          if (lateInThreshold !== null && earlyInThreshold !== null && dayShiftInHour !== null) {
            const toHhMm = (dt: Date) =>
              Number(`${String(dt.getHours()).padStart(2, '0')}.${String(dt.getMinutes()).padStart(2, '0')}`);
            const tIn = toHhMm(dtIn);
            let tOut = toHhMm(dtOut);
            if (tOut < tIn) tOut += 24;
            const shiftVal = Math.floor(dayShiftInHour) + 0.6;
            const late = tIn - (shiftVal - 1);
            const early = shiftVal - 1 - tIn;
            const worked = tOut - tIn;
            let decided: 'PRESENT' | 'HALF_DAY' | 'ABSENT' | null = null;
            if (worked >= workingThreshold) {
              if (late > lateInThreshold || early > earlyInThreshold) decided = 'PRESENT';
            } else if (worked >= shortThreshold) {
              if (late > lateInThreshold || early > earlyInThreshold) decided = 'HALF_DAY';
            } else if (late > lateInThreshold || (early > lateInThreshold && worked < workingThreshold)) {
              decided = 'ABSENT';
            }
            if (decided !== null) status = decided;
            else if (diffHours >= workingThreshold) status = 'PRESENT';
            else if (diffHours >= shortThreshold) status = 'HALF_DAY';
            else status = 'ABSENT';
          } else {
            if (diffHours >= workingThreshold) status = 'PRESENT';
            else if (diffHours >= shortThreshold) status = 'HALF_DAY';
            else status = 'ABSENT';
          }
        } else if (group.inTimes.length > 0) {
          if (isToday) {
            status = 'PRESENT';
            totalHours = 'In Progress';
          } else {
            status = 'ABSENT';
            totalHours = 'Missing OUT';
          }
        }
      } else if (!isCurrentMonth && matchedApproved) {
        if (gazettedName) {
          status = 'HOLIDAY';
          inTime = 'Paid Holiday';
          outTime = 'Paid Holiday';
          totalHours = 'Paid Shift Credit';
        } else if (isWeeklyOff) {
          status = 'WEEKLY_OFF';
          inTime = 'Weekly Off';
          outTime = 'Weekly Off';
          totalHours = 'Rest Day';
        } else {
          status = 'ABSENT';
          inTime = 'No Punch';
          outTime = 'No Punch';
          totalHours = '0.0 hrs';
        }
      } else if (isToday) {
        if (gazettedName) {
          status = 'HOLIDAY';
          inTime = 'Paid Holiday';
          outTime = 'Paid Holiday';
          totalHours = 'Paid Shift Credit';
        } else if (paidLeaveDates[dateStr]) {
          status = 'LEAVE';
          inTime = 'Paid Leave';
          outTime = paidLeaveDates[dateStr];
          totalHours = 'Approved Paid Leave';
        } else if (unpaidLeaveDates[dateStr]) {
          status = 'ABSENT';
          inTime = 'Unpaid Leave (LWP)';
          outTime = unpaidLeaveDates[dateStr];
          totalHours = '0.0 hrs (Salary Cut)';
        } else {
          status = 'UPCOMING';
          inTime = 'Pending Shift IN';
          outTime = '--:--';
          totalHours = 'Ready to Punch';
        }
      } else if (isPast) {
        if (gazettedName) {
          status = 'HOLIDAY';
          inTime = 'Paid Holiday';
          outTime = 'Paid Holiday';
          totalHours = 'Paid Shift Credit';
        } else if (isWeeklyOff) {
          status = 'WEEKLY_OFF';
          inTime = 'Weekly Off';
          outTime = 'Weekly Off';
          totalHours = 'Rest Day';
        } else if (paidLeaveDates[dateStr]) {
          status = 'LEAVE';
          inTime = 'Paid Leave';
          outTime = paidLeaveDates[dateStr];
          totalHours = 'Approved Paid Leave';
        } else if (unpaidLeaveDates[dateStr]) {
          status = 'ABSENT';
          inTime = 'Unpaid Leave (LWP)';
          outTime = unpaidLeaveDates[dateStr];
          totalHours = '0.0 hrs (Salary Cut)';
        } else {
          status = 'ABSENT';
          inTime = 'No Punch';
          outTime = 'No Punch';
          totalHours = '0.0 hrs';
        }
      } else {
        if (isWeeklyOff) {
          status = 'WEEKLY_OFF';
          inTime = 'Weekly Off';
          outTime = 'Weekly Off';
          totalHours = 'Rest Day';
        } else if (gazettedName) {
          status = 'HOLIDAY';
          inTime = 'Paid Holiday';
          outTime = 'Paid Holiday';
          totalHours = 'Paid Shift Credit';
        } else if (paidLeaveDates[dateStr]) {
          status = 'LEAVE';
          inTime = 'Scheduled Paid Leave';
          outTime = paidLeaveDates[dateStr];
          totalHours = 'Starts on Date';
        } else {
          status = 'UPCOMING';
          inTime = 'Scheduled';
          outTime = 'Scheduled';
          totalHours = `${workingThreshold.toFixed(1)}h Shift`;
        }
      }

      const serverDay = !isBeforeJoining ? dayStatusMap[dateStr] : null;
      if (serverDay?.status) {
        const code = String(serverDay.status).trim().toUpperCase();
        if (code === 'P') status = 'PRESENT';
        else if (code === 'HD') status = 'HALF_DAY';
        else if (code === 'A') status = 'ABSENT';
        else if (code === 'WO') status = 'WEEKLY_OFF';
        else if (code === 'H') status = 'HOLIDAY';
      }

      calculatedDays.push({
        date: dateStr,
        day: i,
        status,
        inTime,
        outTime,
        totalHours,
        inImageUrl,
        outImageUrl,
        distance,
        address,
        holidayName,
        shiftName: isBeforeJoining
          ? 'Not Joined Yet'
          : serverDay?.shift_name
          ? serverDay.shift_name
          : holidayName
          ? `${holidayName} (Holiday)`
          : 'General Shift',
        ...(serverDay?.reason ? { reason: String(serverDay.reason) } : {}),
        ...(serverDay?.warning ? { warning: String(serverDay.warning) } : {}),
        ...(serverDay?.late_no_in_week != null ? { lateNoInWeek: Number(serverDay.late_no_in_week) } : {}),
      });
    }

    setDays(calculatedDays);
    const defaultSel =
      calculatedDays.find(
        (x) => selectedYear === todayYear && selectedMonth === todayMonth && x.day === todayDay
      ) || calculatedDays[calculatedDays.length - 1] || null;
    setSelectedDay(defaultSel);
    setLoading(false);
    setRefreshing(false);
    const failedCalls = [
      logsRes,
      dayStatusRes,
      breakRes,
    ].filter((r) => !r || !r.success).length;
    if (isManualRefresh) {
      if (failedCalls === 0) {
        showToast('success', 'Attendance calendar and break logs refreshed.');
      } else if (failedCalls < 3) {
        showToast('info', 'Calendar updated with partial data. Some services did not respond.');
      } else {
        showToast('error', 'Unable to refresh attendance data. Please try again.');
      }
    } else if (failedCalls === 3) {
      showToast('error', 'Failed to load attendance data from server.');
    }
  }, [empCode, unitCode, compCode, selectedMonth, selectedYear, joiningDateStr, todayDay, todayMonth, todayYear, user, showToast]);

  useEffect(() => {
    loadCalendarData();
  }, [loadCalendarData]);

  const summary = useMemo(() => {
    const counts = { P: 0, HD: 0, A: 0, PL: 0, WO: 0, PH: 0 };
    days.forEach((d) => {
      if (d.status === 'PRESENT') counts.P += 1;
      else if (d.status === 'HALF_DAY') counts.HD += 1;
      else if (d.status === 'ABSENT') counts.A += 1;
      else if (d.status === 'LEAVE') counts.PL += 1;
      else if (d.status === 'WEEKLY_OFF') counts.WO += 1;
      else if (d.status === 'HOLIDAY') counts.PH += 1;
    });
    return counts;
  }, [days]);

  const selectedMeta = selectedDay ? STATUS_META[selectedDay.status] : null;
  const leadingBlanks = useMemo(() => Array.from({ length: firstDayOfWeek }), [firstDayOfWeek]);
  const activeBreaksCount = breakRecords.filter((b) => b.isActive).length;

  return (
    <div>
      {toast && (
        <div
          role="status"
          style={{
            position: 'fixed',
            top: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 1000,
            maxWidth: 'calc(100% - 32px)',
            width: 380,
            padding: '10px 14px',
            borderRadius: 12,
            fontSize: 12.5,
            fontWeight: 700,
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.16)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            background:
              toast.type === 'success'
                ? '#DCFCE7'
                : toast.type === 'error'
                ? '#FEE2E2'
                : '#E0F2FE',
            color:
              toast.type === 'success'
                ? '#15803D'
                : toast.type === 'error'
                ? '#B91C1C'
                : '#0369A1',
            border:
              toast.type === 'success'
                ? '1px solid #BBF7D0'
                : toast.type === 'error'
                ? '1px solid #FECACA'
                : '1px solid #BAE6FD',
          }}
        >
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            style={{
              border: 'none',
              background: 'transparent',
              color: 'inherit',
              fontWeight: 800,
              cursor: 'pointer',
              fontSize: 14,
              lineHeight: 1,
              padding: 0,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* Header Card with Month Navigation & Refresh */}
      <div className="card" style={{ padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CalendarIcon size={18} color="#C62828" />
            <div>
              <div style={{ fontWeight: 800, fontSize: 15 }}>Monthly Calendar</div>
              <div style={{ fontSize: 11.5, color: '#64748B' }}>
                {policyInfo.policyName} • Off: {policyInfo.weekOffLabel}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={refreshing || loading}
            onClick={() => loadCalendarData(true)}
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
              cursor: refreshing || loading ? 'not-allowed' : 'pointer',
              opacity: refreshing || loading ? 0.65 : 1,
            }}
          >
            <RefreshCw size={12} /> {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {/* Sub-tabs: Calendar / Breaks */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 6,
            background: '#F1F5F9',
            padding: 4,
            borderRadius: 10,
            marginBottom: 12,
          }}
        >
          <button
            type="button"
            onClick={() => setActiveTab('calendar')}
            style={{
              border: 'none',
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              background: activeTab === 'calendar' ? '#FFFFFF' : 'transparent',
              color: activeTab === 'calendar' ? '#C62828' : '#64748B',
              boxShadow: activeTab === 'calendar' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
            }}
          >
            <CalendarIcon size={14} /> Calendar
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('break')}
            style={{
              border: 'none',
              borderRadius: 8,
              padding: '8px 10px',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
              background: activeTab === 'break' ? '#FFFFFF' : 'transparent',
              color: activeTab === 'break' ? '#C62828' : '#64748B',
              boxShadow: activeTab === 'break' ? '0 1px 3px rgba(15,23,42,0.08)' : 'none',
            }}
          >
            <Coffee size={14} /> Breaks ({breakRecords.length})
          </button>
        </div>

        {/* Month Selector */}
        {activeTab === 'calendar' && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="Previous month"
              style={{
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                borderRadius: 8,
                width: 34,
                height: 34,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronLeft size={16} />
            </button>
            <div style={{ fontWeight: 800, fontSize: 15, color: '#0F172A' }}>{monthName}</div>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="Next month"
              style={{
                border: '1px solid #E2E8F0',
                background: '#FFFFFF',
                borderRadius: 8,
                width: 34,
                height: 34,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="card" style={{ textAlign: 'center', color: '#64748B', fontSize: 13, padding: 28 }}>
          Loading {activeTab === 'calendar' ? 'monthly attendance' : 'break logs'}...
        </div>
      ) : activeTab === 'break' ? (
        <div>
          {/* Break Summary Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
            <div className="card" style={{ marginBottom: 0, textAlign: 'center', padding: 14 }}>
              <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700, marginBottom: 4 }}>
                TOTAL BREAK TIME
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#C62828' }}>
                {formatDuration(totalBreakMins)}
              </div>
              <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{totalBreakMins} minutes</div>
            </div>
            <div className="card" style={{ marginBottom: 0, textAlign: 'center', padding: 14 }}>
              <div style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700, marginBottom: 4 }}>
                NUMBER OF BREAKS
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A' }}>
                {breakRecords.length}
              </div>
              <div style={{ fontSize: 11, color: activeBreaksCount > 0 ? '#15803D' : '#94A3B8', marginTop: 2 }}>
                {activeBreaksCount > 0 ? `${activeBreaksCount} active now` : 'All completed'}
              </div>
            </div>
          </div>

          {/* Break List */}
          {breakRecords.length === 0 ? (
            <div className="card" style={{ textAlign: 'center', color: '#64748B', fontSize: 13, padding: 24 }}>
              No breaks recorded today.
            </div>
          ) : (
            breakRecords.map((b) => (
              <div key={b.breakNo} className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 800, fontSize: 14 }}>
                    <Coffee size={15} color="#C62828" />
                    Break #{b.breakNo}
                  </div>
                  <span
                    className="badge"
                    style={{
                      background: b.isActive ? '#FEF3C7' : '#DCFCE7',
                      color: b.isActive ? '#B45309' : '#15803D',
                    }}
                  >
                    {b.isActive ? 'Active' : formatDuration(b.durationMins)}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, color: '#475569' }}>
                  <span>
                    Start: <b>{b.startTime}</b>
                  </span>
                  <span>
                    End: <b>{b.endTime}</b>
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div>
          {/* Summary Pills */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 14 }}>
            {[
              { count: summary.P, ...STATUS_META.PRESENT },
              { count: summary.HD, ...STATUS_META.HALF_DAY },
              { count: summary.A, ...STATUS_META.ABSENT },
              { count: summary.PL, ...STATUS_META.LEAVE },
              { count: summary.WO, ...STATUS_META.WEEKLY_OFF },
              { count: summary.PH, ...STATUS_META.HOLIDAY },
            ].map((item) => (
              <div
                key={item.label}
                style={{
                  background: item.bg,
                  color: item.color,
                  borderRadius: 12,
                  padding: '8px 10px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 17, fontWeight: 800 }}>{item.count}</div>
                <div style={{ fontSize: 10.5, fontWeight: 700 }}>{item.label}</div>
              </div>
            ))}
          </div>

          {/* Calendar Grid */}
          <div className="card" style={{ padding: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 6 }}>
              {WEEKDAYS.map((w) => (
                <div
                  key={w}
                  style={{
                    textAlign: 'center',
                    fontSize: 11,
                    fontWeight: 700,
                    color: '#64748B',
                    padding: '4px 0',
                  }}
                >
                  {w}
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
              {leadingBlanks.map((_, idx) => (
                <div key={`blank-${idx}`} />
              ))}
              {days.map((d) => {
                const meta = STATUS_META[d.status];
                const isSelected = selectedDay?.date === d.date;
                const isTodayCell =
                  selectedYear === todayYear && selectedMonth === todayMonth && d.day === todayDay;
                return (
                  <button
                    key={d.date}
                    type="button"
                    onClick={() => setSelectedDay(d)}
                    style={{
                      border: isSelected
                        ? `2px solid #C62828`
                        : isTodayCell
                        ? `1.5px solid #0F172A`
                        : '1px solid transparent',
                      background: meta.bg,
                      color: meta.color,
                      borderRadius: 10,
                      padding: '6px 2px',
                      minHeight: 44,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 1,
                      cursor: 'pointer',
                    }}
                  >
                    <span style={{ fontSize: 12.5, fontWeight: 800 }}>{d.day}</span>
                    <span style={{ fontSize: 9.5, fontWeight: 700 }}>{meta.short}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Selected Day Detail Card */}
          {selectedDay && selectedMeta && (
            <div className="card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                <div>
                  <div style={{ fontWeight: 800, fontSize: 15 }}>{selectedDay.date}</div>
                  <div style={{ fontSize: 11.5, color: '#64748B' }}>
                    {selectedDay.shiftName || 'General Shift'}
                  </div>
                </div>
                <span
                  className="badge"
                  style={{ background: selectedMeta.bg, color: selectedMeta.color }}
                >
                  {selectedMeta.label}
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                  background: '#FAF8F2',
                  borderRadius: 10,
                  padding: 10,
                  marginBottom: 10,
                  fontSize: 12.5,
                }}
              >
                <div>
                  <div style={{ color: '#64748B', fontSize: 11, fontWeight: 600 }}>IN TIME</div>
                  <div style={{ fontWeight: 800, color: '#0F172A' }}>{selectedDay.inTime || '—'}</div>
                </div>
                <div>
                  <div style={{ color: '#64748B', fontSize: 11, fontWeight: 600 }}>OUT TIME</div>
                  <div style={{ fontWeight: 800, color: '#0F172A' }}>{selectedDay.outTime || '—'}</div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: '#334155', marginBottom: 6 }}>
                <Clock size={14} color="#64748B" />
                <span>
                  Duration: <b>{selectedDay.totalHours || '—'}</b>
                </span>
              </div>

              {selectedDay.holidayName && (
                <div style={{ fontSize: 12.5, color: '#0F766E', fontWeight: 700, marginBottom: 6 }}>
                  Holiday: {selectedDay.holidayName}
                </div>
              )}

              {selectedDay.reason && (
                <div style={{ fontSize: 12, color: '#475569', marginBottom: 4 }}>
                  <b>Reason:</b> {selectedDay.reason}
                </div>
              )}

              {selectedDay.warning && (
                <div style={{ fontSize: 12, color: '#B45309', fontWeight: 600, marginBottom: 4 }}>
                  {selectedDay.warning}
                </div>
              )}

              {(selectedDay.distance || selectedDay.address) && (
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, fontSize: 12, color: '#64748B', marginTop: 6 }}>
                  <MapPin size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>
                    {selectedDay.address || ''}
                    {selectedDay.distance ? ` (${selectedDay.distance}m)` : ''}
                  </span>
                </div>
              )}

              {(selectedDay.inImageUrl || selectedDay.outImageUrl) && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 10 }}>
                  {selectedDay.inImageUrl && (
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B', marginBottom: 4 }}>
                        IN PHOTO
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            url: resolveImgUrl(selectedDay.inImageUrl),
                            title: `Punch IN Photo • ${selectedDay.date}`,
                          })
                        }
                        style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                      >
                        <img
                          src={resolveImgUrl(selectedDay.inImageUrl)}
                          alt="Punch In"
                          style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 10, border: '1px solid #E2E8F0', display: 'block' }}
                        />
                      </button>
                    </div>
                  )}
                  {selectedDay.outImageUrl && (
                    <div>
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#64748B', marginBottom: 4 }}>
                        OUT PHOTO
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewPhoto({
                            url: resolveImgUrl(selectedDay.outImageUrl),
                            title: `Punch OUT Photo • ${selectedDay.date}`,
                          })
                        }
                        style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
                      >
                        <img
                          src={resolveImgUrl(selectedDay.outImageUrl)}
                          alt="Punch Out"
                          style={{ width: '100%', height: 110, objectFit: 'cover', borderRadius: 10, border: '1px solid #E2E8F0', display: 'block' }}
                        />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Month Days Count Footer */}
          <div style={{ textAlign: 'center', fontSize: 11, color: '#94A3B8', marginBottom: 8 }}>
            Showing {daysInMonth} days for {monthName}
          </div>
        </div>
      )}

      {/* Fullscreen Photo Preview Modal */}
      {previewPhoto && (
        <div
          onClick={() => setPreviewPhoto(null)}
          role="dialog"
          aria-modal="true"
          aria-label={previewPhoto.title}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'rgba(15, 23, 42, 0.85)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: 460,
              background: '#0F172A',
              borderRadius: 16,
              overflow: 'hidden',
              boxShadow: '0 20px 50px rgba(0,0,0,0.4)',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '10px 14px',
                color: '#FFFFFF',
                borderBottom: '1px solid rgba(255,255,255,0.12)',
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 700 }}>{previewPhoto.title}</span>
              <button
                type="button"
                onClick={() => setPreviewPhoto(null)}
                aria-label="Close photo preview"
                style={{
                  border: 'none',
                  background: 'rgba(255,255,255,0.15)',
                  color: '#FFFFFF',
                  borderRadius: 8,
                  width: 30,
                  height: 30,
                  fontSize: 18,
                  lineHeight: 1,
                  cursor: 'pointer',
                }}
              >
                ×
              </button>
            </div>
            <img
              src={previewPhoto.url}
              alt={previewPhoto.title}
              style={{
                width: '100%',
                maxHeight: '72vh',
                objectFit: 'contain',
                display: 'block',
                background: '#020617',
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
