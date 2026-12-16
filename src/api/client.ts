import { useEffect } from 'react';

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

export const ANDROID_API_KEY = 'c_iwIXRC1zx-ejzyaazVOTWbx8mlCR9fZRdN7gBoAoc';

export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  statusCode?: number;
}

const DEVICE_ID_KEY = 'ihms_web_device_id';

export function getWebDeviceId(): string {
  let id = localStorage.getItem(DEVICE_ID_KEY);
  if (!id) {
    id = `web-${crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
  }
  return id;
}

let csrfTokenCache: string | null = null;

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export function clearCsrfTokenCache() {
  csrfTokenCache = null;
}

async function ensureCsrfToken(forceRefresh = false): Promise<string | null> {
  if (!forceRefresh) {
    const cookieToken = getCookie('csrftoken');
    if (cookieToken) {
      csrfTokenCache = cookieToken;
      return cookieToken;
    }
    if (csrfTokenCache) return csrfTokenCache;
  }
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/csrf/`, {
      method: 'GET',
      credentials: 'include',
    });
    if (res.ok) {
      const json = await res.json();
      csrfTokenCache = json?.csrfToken || getCookie('csrftoken') || null;
      return csrfTokenCache;
    }
  } catch {
    // ignore
  }
  return getCookie('csrftoken');
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: any;
    extraHeaders?: Record<string, string>;
  } = {},
  _retriedCsrf = false
): Promise<ApiResponse<T>> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    ...(options.extraHeaders || {}),
  };

  if (method === 'POST') {
    const csrf = await ensureCsrfToken(_retriedCsrf);
    if (csrf) headers['X-CSRFToken'] = csrf;
  }

  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
    });

    const text = await res.text();
    let parsed: any = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }

    if (!res.ok) {
      if (
        method === 'POST' &&
        res.status === 403 &&
        !_retriedCsrf &&
        typeof text === 'string' &&
        text.toLowerCase().includes('csrf')
      ) {
        clearCsrfTokenCache();
        return apiRequest<T>(path, options, true);
      }

      const textErr =
        typeof parsed === 'string' && parsed.trim()
          ? parsed.trim().startsWith('<') || parsed.includes('Traceback') || parsed.length > 300
            ? res.status === 404
              ? 'Feature not available on server (HTTP 404)'
              : `Server Error (HTTP ${res.status})`
            : parsed
          : null;

      let objErr: string | null = null;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        objErr = parsed.detail || parsed.message || parsed.error || null;
        if (!objErr) {
          const fieldErrors = Object.entries(parsed)
            .map(([field, err]) => `${field}: ${Array.isArray(err) ? err.join(', ') : String(err)}`)
            .join(', ');
          if (fieldErrors) objErr = fieldErrors;
        }
      }

      const errMsg =
        (Array.isArray(parsed) ? parsed.join(', ') : null) ||
        objErr ||
        textErr ||
        `HTTP ${res.status}`;
      return { success: false, error: errMsg, statusCode: res.status, data: parsed };
    }
    return { success: true, data: parsed, statusCode: res.status };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Network error. Please check your internet connection.',
      statusCode: 0,
    };
  }
}

export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
