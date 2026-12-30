const API_BASE =
  (import.meta.env.VITE_DAYBREAK_API_URL as string | undefined)?.replace(
    /\/+$/,
    ''
  ) || 'http://127.0.0.1:8000/api/v1';

export async function checkPythonBackendHealth(): Promise<{
  connected: boolean;
  dryRunDefault?: boolean;
}> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 1400);
  try {
    const res = await fetch(`${API_BASE}/health`, {
      signal: controller.signal,
    });
    if (!res.ok) return { connected: false };
    const data = await res.json();
    return {
      connected: data?.status === 'ok',
      dryRunDefault: Boolean(data?.dry_run_default),
    };
  } catch {
    return { connected: false };
  } finally {
    window.clearTimeout(timeout);
  }
}

export async function callPythonApi<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });
  if (!res.ok) {
    let message = `API error (${res.status})`;
    try {
      const err = await res.json();
      if (err?.detail) message = String(err.detail);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function getConfiguredApiBase(): string {
  return API_BASE;
}
