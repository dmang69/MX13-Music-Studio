const DEFAULT_API_BASE =
  (window as unknown as { mx13Desktop?: { apiBase?: string } }).mx13Desktop?.apiBase ||
  (window.location.protocol === 'file:' ? 'http://127.0.0.1:8013' : '');

export const API_BASE = DEFAULT_API_BASE;

let authToken: string | null = localStorage.getItem('mx13_token');

export function setAuthToken(token: string | null) {
  authToken = token;
  if (token) {
    localStorage.setItem('mx13_token', token);
  } else {
    localStorage.removeItem('mx13_token');
  }
}

export function getAuthToken(): string | null {
  return authToken;
}

export function resolveMediaUrl(url?: string): string {
  if (!url) return './assets/mx13-music-logo.png';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:') || url.startsWith('blob:')) {
    return url;
  }
  if (url.startsWith('/api/')) {
    return `${API_BASE}${url}`;
  }
  if (url.startsWith('/assets/')) {
    return `.${url}`;
  }
  return url;
}

export async function apiRequest<T = any>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    let detail: unknown = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || JSON.stringify(data);
    } catch {
      detail = await res.text().catch(() => detail);
    }
    throw new Error(typeof detail === 'string' ? detail : detail && typeof detail === 'object' && 'message' in detail ? String(detail.message) : 'The request could not be completed.');
  }
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export function connectJobsSocket(onEvent: (event: any) => void): () => void {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = API_BASE
    ? API_BASE.replace(/^http/, 'ws')
    : `${proto}//${window.location.host}`;
  let ws: WebSocket | null = null;
  let closed = false;

  const open = () => {
    if (closed) return;
    if (!authToken) {
      setTimeout(open, 2000);
      return;
    }
    try {
      ws = new WebSocket(`${host}/ws/jobs?token=${encodeURIComponent(authToken)}`);
      ws.onmessage = (ev) => {
        try {
          onEvent(JSON.parse(ev.data));
        } catch {
          // ignore malformed messages
        }
      };
      ws.onclose = () => {
        if (!closed) {
          setTimeout(open, 4000);
        }
      };
    } catch {
      // ignore offline WS errors
    }
  };
  open();
  return () => {
    closed = true;
    try {
      ws?.close();
    } catch {
      // noop
    }
  };
}
