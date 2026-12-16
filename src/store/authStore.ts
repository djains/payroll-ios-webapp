import { create } from 'zustand';
import { ANDROID_API_KEY, apiRequest, clearCsrfTokenCache, getWebDeviceId } from '../api/client';

export interface WebUser {
  username: string;
  empCode: string;
  name: string;
  role: string;
  compCode: string;
  companyName: string;
  unitCode: string;
  unitName: string;
  unitLatitude?: number;
  unitLongitude?: number;
  unitDistance?: number;
}

interface AuthState {
  user: WebUser | null;
  isRestoring: boolean;
  isLoading: boolean;
  error: string | null;
  login: (username: string, password: string, companyName?: string) => Promise<boolean>;
  restore: () => Promise<void>;
  updateUser: (updates: Partial<WebUser>) => void;
  logout: () => Promise<void>;
}

const SESSION_KEY = 'ihms_web_user';

function persistUser(user: WebUser) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  } catch {
    // ignore
  }
}

/**
 * Resolve full employee profile (real name, unit, company, coordinates)
 * using the exact same fallback cascade as IHMS-M authStore.
 */
async function resolveUserFromBackend(u: any, fallbackUsername: string, fallbackCompanyName = ''): Promise<WebUser> {
  const username = String(u.username || fallbackUsername).trim();
  const empCode = String(u.legacy_login_id || u.emp_code || username).trim();
  const backendRoleName = String(typeof u.role === 'string' ? u.role : u.role?.name || '').trim();
  const roleUpper = backendRoleName.toUpperCase();

  let role = 'EMPLOYEE';
  if (u.is_superuser || u.is_staff) {
    role = 'SUPER_ADMIN';
  } else if (
    backendRoleName.toLowerCase().includes('company admin') ||
    backendRoleName.toLowerCase() === 'admin' ||
    (typeof u.comp_code === 'string' && u.comp_code && !u.unit_code)
  ) {
    role = 'COMPANY_ADMIN';
  } else if (roleUpper) {
    role = roleUpper;
  }

  const isCompanyAdmin = role === 'COMPANY_ADMIN' || backendRoleName.toLowerCase().includes('company');
  const isSuperAdmin = role === 'SUPER_ADMIN';

  let resolvedName = String(
    u.profile?.emp_name ||
      u.emp_name ||
      u.name ||
      u.full_name ||
      (isSuperAdmin ? 'Super Administrator' : username)
  ).trim();

  let unitCode = String(u.unit_code || u.scope?.unit_code || '').trim();
  let unitName = String(u.profile?.unit_name || u.scope?.unit_name || unitCode || '').trim();
  let compCode = String(u.comp_code || u.scope?.comp_code || '').trim();
  let companyName = String(
    u.scope?.comp_name || u.scope?.company_name || fallbackCompanyName || ''
  ).trim();
  let unitLatitude = u.scope?.unit_latitude ? parseFloat(u.scope.unit_latitude) : undefined;
  let unitLongitude = u.scope?.unit_longitude ? parseFloat(u.scope.unit_longitude) : undefined;
  let unitDistance = u.scope?.unit_distance ? parseFloat(u.scope.unit_distance) : undefined;

  if (!isCompanyAdmin) {
    // 1. Mobile GetUserDetails (primary source for EMP_NAME, UNIT_NAME, COMP_NAME)
    try {
      const udRes = await apiRequest<any>(
        `/api/mobile/GetUserDetails/?userName=${encodeURIComponent(username)}`,
        { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
      );
      if (udRes.success && udRes.data) {
        const uList = Array.isArray(udRes.data) ? udRes.data : [udRes.data];
        const uData = uList[0];
        if (uData) {
          if (uData.EMP_NAME && String(uData.EMP_NAME).trim()) {
            resolvedName = String(uData.EMP_NAME).trim();
          }
          if (uData.UNIT_NAME && String(uData.UNIT_NAME).trim()) {
            unitName = String(uData.UNIT_NAME).trim();
          }
          if (uData.UNIT_CODE && String(uData.UNIT_CODE).trim() && !unitCode) {
            unitCode = String(uData.UNIT_CODE).trim();
          }
          if (uData.COMP_NAME && String(uData.COMP_NAME).trim()) {
            companyName = String(uData.COMP_NAME).trim();
          }
          if (uData.COMP_CODE && String(uData.COMP_CODE).trim() && !compCode) {
            compCode = String(uData.COMP_CODE).trim();
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. HR Employees Master
    if (!resolvedName || resolvedName === username || !unitName) {
      try {
        const hrRes = await apiRequest<any>(
          `/api/hr/employees/?search=${encodeURIComponent(empCode)}`
        );
        if (hrRes.success && hrRes.data) {
          const list = hrRes.data.results || hrRes.data;
          const match = Array.isArray(list)
            ? list.find(
                (e: any) =>
                  String(e.emp_code || '').toLowerCase() === empCode.toLowerCase() ||
                  String(e.emp_code || '').toLowerCase() === username.toLowerCase() ||
                  e.login_id === username
              )
            : list?.emp_code === empCode
            ? list
            : null;
          if (match) {
            if (match.emp_name && String(match.emp_name).trim()) {
              resolvedName = String(match.emp_name).trim();
            }
            if (match.unit_name && String(match.unit_name).trim()) {
              unitName = String(match.unit_name).trim();
            }
            if (match.unit_code && String(match.unit_code).trim() && !unitCode) {
              unitCode = String(match.unit_code).trim();
            }
          }
        }
      } catch {
        // ignore
      }
    }

    // 3. Attendance Logs fallback for authentic employee name
    if (!resolvedName || resolvedName === username || resolvedName === empCode) {
      try {
        const logRes = await apiRequest<any>(
          `/api/attendance/android-logs/?emp_code=${encodeURIComponent(empCode)}`,
          { extraHeaders: { 'X-API-Key': ANDROID_API_KEY } }
        );
        if (logRes.success && logRes.data) {
          const lList = Array.isArray(logRes.data) ? logRes.data : logRes.data.results || [];
          const lMatch =
            lList.find(
              (l: any) =>
                String(l.emp_code || '').toLowerCase() === empCode.toLowerCase() ||
                String(l.EMP_CODE || '').toLowerCase() === empCode.toLowerCase()
            ) || lList[0];
          const foundName = lMatch?.emp_name || lMatch?.EMP_NAME;
          if (foundName && String(foundName).trim()) {
            resolvedName = String(foundName).trim();
          }
        }
      } catch {
        // ignore
      }
    }

    // 4. Muster Sheet fallback for authentic employee name
    if (!resolvedName || resolvedName === username || resolvedName === empCode) {
      try {
        const now = new Date();
        const mUrl = unitCode
          ? `/api/attendance/muster-sheet/?unit_code=${encodeURIComponent(unitCode)}&month=${now.getMonth() + 1}&year=${now.getFullYear()}`
          : `/api/attendance/muster-sheet/?month=${now.getMonth() + 1}&year=${now.getFullYear()}`;
        const mRes = await apiRequest<any>(mUrl);
        if (mRes.success && mRes.data) {
          const mList = Array.isArray(mRes.data) ? mRes.data : mRes.data.results || [];
          const mMatch = mList.find(
            (m: any) => String(m.emp_code || '').toLowerCase() === empCode.toLowerCase()
          );
          if (mMatch?.emp_name && String(mMatch.emp_name).trim()) {
            resolvedName = String(mMatch.emp_name).trim();
          }
        }
      } catch {
        // ignore
      }
    }
  }

  // 5. Company name fallback from /api/masters/company-logo/
  if (!companyName && compCode) {
    try {
      const logoRes = await apiRequest<any>('/api/masters/company-logo/');
      if (logoRes.success && logoRes.data?.company_name) {
        companyName = String(logoRes.data.company_name).trim();
      }
    } catch {
      // ignore
    }
  }

  return {
    username,
    empCode,
    name: resolvedName || username,
    role,
    compCode,
    companyName,
    unitCode,
    unitName,
    unitLatitude: unitLatitude && !isNaN(unitLatitude) ? unitLatitude : undefined,
    unitLongitude: unitLongitude && !isNaN(unitLongitude) ? unitLongitude : undefined,
    unitDistance: unitDistance && !isNaN(unitDistance) ? unitDistance : undefined,
  };
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isRestoring: true,
  isLoading: false,
  error: null,

  updateUser: (updates: Partial<WebUser>) => {
    const cur = get().user;
    if (!cur) return;
    const next = { ...cur, ...updates };
    persistUser(next);
    set({ user: next });
  },

  restore: async () => {
    set({ isRestoring: true });
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as WebUser;
        set({ user: cached, isRestoring: false });

        // Refresh session & resolve real employee name in background
        const me = await apiRequest<any>('/api/auth/me/');
        if (!me.success || !me.data) {
          if (me.statusCode === 401 || me.statusCode === 403) {
            localStorage.removeItem(SESSION_KEY);
            set({ user: null });
          }
          return;
        }

        const refreshed = await resolveUserFromBackend(
          me.data,
          cached.username,
          cached.companyName
        );
        // Preserve previously resolved real name if background fallback returned username
        if (
          (!refreshed.name || refreshed.name === refreshed.username) &&
          cached.name &&
          cached.name !== cached.username
        ) {
          refreshed.name = cached.name;
        }
        persistUser(refreshed);
        set({ user: refreshed });
        return;
      }
    } catch {
      // ignore
    }
    set({ isRestoring: false });
  },

  login: async (username: string, password: string, companyName = '') => {
    const cleanUser = username.trim();
    if (!cleanUser || !password) {
      set({ error: 'Username and password are required.' });
      return false;
    }
    set({ isLoading: true, error: null });
    clearCsrfTokenCache();

    let res = await apiRequest<any>('/api/auth/login/', {
      method: 'POST',
      body: { username: cleanUser, password },
    });

    // Fallback uppercase retry (matches IHMS-M: e.g. x00005 -> X00005)
    if (!res.success && cleanUser !== cleanUser.toUpperCase()) {
      const retryRes = await apiRequest<any>('/api/auth/login/', {
        method: 'POST',
        body: { username: cleanUser.toUpperCase(), password },
      });
      if (retryRes.success && retryRes.data) {
        res = retryRes;
      }
    }

    if (!res.success || !res.data) {
      set({ isLoading: false, error: res.error || 'Invalid credentials.' });
      return false;
    }

    // Django rotates CSRF token on login
    clearCsrfTokenCache();

    const webUser = await resolveUserFromBackend(res.data, cleanUser, companyName);

    persistUser(webUser);
    set({ user: webUser, isLoading: false, error: null });

    // Notify backend mobile-settings if Employee (non-blocking)
    if (webUser.role !== 'SUPER_ADMIN' && !webUser.role.includes('ADMIN')) {
      const deviceId = getWebDeviceId();
      apiRequest('/api/attendance/mobile-settings/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          action: 'CHECK_DEVICE_LOGIN',
          emp_code: webUser.empCode,
          emp_name: webUser.name,
          device_id: deviceId,
          ...(webUser.compCode ? { comp_code: webUser.compCode } : {}),
        },
      }).catch(() => {});
    }

    return true;
  },

  logout: async () => {
    const user = get().user;
    if (user && user.role !== 'SUPER_ADMIN' && !user.role.includes('ADMIN')) {
      const deviceId = getWebDeviceId();
      await apiRequest('/api/attendance/mobile-settings/', {
        method: 'POST',
        extraHeaders: { 'X-API-Key': ANDROID_API_KEY },
        body: {
          action: 'UNLOCK_DEVICE',
          emp_code: user.empCode,
          emp_name: user.name,
          device_id: deviceId,
          ...(user.compCode ? { comp_code: user.compCode } : {}),
        },
      }).catch(() => {});
    }
    await apiRequest('/api/auth/logout/', { method: 'POST' }).catch(() => {});
    clearCsrfTokenCache();
    localStorage.removeItem(SESSION_KEY);
    set({ user: null, error: null });
  },
}));
