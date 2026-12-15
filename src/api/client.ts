import { useEffect } from 'react';

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? '' : 'https://payroll.coreal.in');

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

async function ensureCsrfToken(): Promise<string | null> {
  if (csrfTokenCache) return csrfTokenCache;
  try {
    const res = await fetch(`${API_BASE_URL}/api/auth/csrf/`, {
      method: 'GET',
      credentials: 'include',
    });
    if (res.ok) {
      const json = await res.json();
      csrfTokenCache = json?.csrfToken || null;
      return csrfTokenCache;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: 'GET' | 'POST';
    body?: any;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<ApiResponse<T>> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.extraHeaders || {}),
  };

  if (method === 'POST') {
    const csrf = await ensureCsrfToken();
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
      const textErr =
        typeof parsed === 'string' && parsed.trim()
          ? parsed.trim().startsWith('<')
            ? res.status === 404
              ? 'Feature not available on server (HTTP 404)'
              : `Server Error (HTTP ${res.status})`
            : parsed
          : null;
      const errMsg =
        (Array.isArray(parsed) ? parsed.join(', ') : null) ||
        parsed?.detail ||
        parsed?.message ||
        parsed?.error ||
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
