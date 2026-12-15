import { create } from 'zustand';
import { ANDROID_API_KEY, apiRequest, getWebDeviceId } from '../api/client';

export interface WebUser {
  username: string;
  empCode: string;
  name: string;
  role: string;
  compCode: string;
  companyName: string;
  unitCode: string;
  unitName: string;
}

interface AuthState {
  user: WebUser | null;
  isRestoring: boolean;
  isLoading: boolean;
  error: string | null;
  login: (username: string, password: string, companyName?: string) => Promise<boolean>;
  restore: () => Promise<void>;
  logout: () => Promise<void>;
}

const SESSION_KEY = 'ihms_web_user';

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isRestoring: true,
  isLoading: false,
  error: null,

  restore: async () => {
    set({ isRestoring: true });
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (raw) {
        const cached = JSON.parse(raw) as WebUser;
        set({ user: cached, isRestoring: false });
        // Refresh session in background
        const me = await apiRequest<any>('/api/auth/me/');
        if (!me.success) {
          localStorage.removeItem(SESSION_KEY);
          set({ user: null });
        }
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

    const res = await apiRequest<any>('/api/auth/login/', {
      method: 'POST',
      body: { username: cleanUser, password },
    });

    if (!res.success || !res.data) {
      set({ isLoading: false, error: res.error || 'Invalid credentials.' });
      return false;
    }

    const u = res.data;
    const roleName = String(typeof u.role === 'string' ? u.role : u.role?.name || '').toUpperCase();
    const empCode = String(u.emp_code || u.username || cleanUser).trim();
    const compCode = String(u.comp_code || u.scope?.comp_code || '').trim();
    const webUser: WebUser = {
      username: String(u.username || cleanUser),
      empCode,
      name: String(u.name || u.full_name || u.username || cleanUser),
      role: u.is_superuser || u.is_staff ? 'SUPER_ADMIN' : roleName || 'EMPLOYEE',
      compCode,
      companyName: String(companyName || u.scope?.comp_name || u.scope?.company_name || ''),
      unitCode: String(u.unit_code || u.scope?.unit_code || ''),
      unitName: String(u.scope?.unit_name || u.unit_code || ''),
    };

    localStorage.setItem(SESSION_KEY, JSON.stringify(webUser));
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
    localStorage.removeItem(SESSION_KEY);
    set({ user: null, error: null });
  },
}));
