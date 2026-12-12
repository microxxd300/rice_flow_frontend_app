import { API_CONFIG, API_ROUTES } from '@/config';
import { tokenStorage } from './tokenStorage';

const BASE_URL: string = (API_CONFIG as any).baseURL as string;
const DEFAULT_TIMEOUT: number = (API_CONFIG as any).timeout ?? 30000;

// The server's 403 codes for an account that must confirm its email or replace a temporary
// password first (backend apps/accounts/authentication.py)
const GATE_CODES = new Set(['email_not_verified', 'password_change_required']);
let gateHandler: ((code: string) => void) | null = null;

/** The auth store listens here, so any refused request opens the right screen. */
export function onAccountGate(handler: (code: string) => void): void {
  gateHandler = handler;
}

class ApiClient {
  private getToken(): Promise<string | null> {
    return tokenStorage.getAccessToken();
  }

  // One refresh at a time: the server rotates refresh tokens and rejects a used one,
  // so parallel 401s must share a single refresh instead of each sending the old token.
  private refreshing: Promise<string | null> | null = null;

  private doRefresh(): Promise<string | null> {
    if (!this.refreshing) {
      this.refreshing = this.refreshOnce().finally(() => { this.refreshing = null; });
    }
    return this.refreshing;
  }

  private async refreshOnce(): Promise<string | null> {
    const refreshToken = await tokenStorage.getRefreshToken();
    if (!refreshToken) return null;
    try {
      const res = await fetch(`${BASE_URL}/${API_ROUTES.token.refresh}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });
      if (!res.ok) throw new Error('refresh failed');
      const { access, refresh } = await res.json();
      // Keep the rotated refresh token; the previous one no longer works
      await tokenStorage.setTokens(access, refresh);
      return access as string;
    } catch {
      await tokenStorage.clear();
      return null;
    }
  }

  private async request<T>(
    method: string,
    url: string,
    data?: any,
    options?: { timeout?: number }
  ): Promise<{ data: T }> {
    const token = await this.getToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'ngrok-skip-browser-warning': 'true',
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const timeout = options?.timeout ?? DEFAULT_TIMEOUT;
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), timeout);

    const init: RequestInit = { method, headers, signal: controller.signal };
    if (data !== undefined) init.body = JSON.stringify(data);

    let res = await fetch(`${BASE_URL}/${url}`, init);
    clearTimeout(tid);

    if (res.status === 401) {
      const newToken = await this.doRefresh();
      if (newToken) {
        headers['Authorization'] = `Bearer ${newToken}`;
        const ctrl2 = new AbortController();
        const tid2 = setTimeout(() => ctrl2.abort(), timeout);
        res = await fetch(`${BASE_URL}/${url}`, { ...init, headers, signal: ctrl2.signal });
        clearTimeout(tid2);
      }
    }

    if (!res.ok) {
      const body = await res.json().catch(() => ({ detail: res.statusText }));
      const err: any = new Error(`HTTP ${res.status}`);
      err.response = { status: res.status, data: body };
      if (res.status === 403 && GATE_CODES.has(body?.code)) gateHandler?.(body.code);
      throw err;
    }

    if (res.status === 204) return { data: null as any };
    return { data: await res.json() };
  }

  async get<T>(url: string, config?: any) {
    return this.request<T>('GET', url, undefined, config);
  }

  async post<T>(url: string, data?: any, config?: any) {
    return this.request<T>('POST', url, data, config);
  }

  async put<T>(url: string, data?: any, config?: any) {
    return this.request<T>('PUT', url, data, config);
  }

  async patch<T>(url: string, data?: any, config?: any) {
    return this.request<T>('PATCH', url, data, config);
  }

  async delete<T>(url: string, config?: any) {
    return this.request<T>('DELETE', url, undefined, config);
  }

  /** Ask the server to revoke the stored refresh token. Best effort: logout goes ahead offline. */
  async revokeRefreshToken(): Promise<void> {
    const refreshToken = await tokenStorage.getRefreshToken();
    if (!refreshToken) return;
    const controller = new AbortController();
    const tid = setTimeout(() => controller.abort(), 5000);
    try {
      await fetch(`${BASE_URL}/${API_ROUTES.auth.logout}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
        body: JSON.stringify({ refresh: refreshToken }),
        signal: controller.signal,
      });
    } catch {
      // offline or server unreachable: the token still expires on its own
    } finally {
      clearTimeout(tid);
    }
  }
}

export const apiClient = new ApiClient();
