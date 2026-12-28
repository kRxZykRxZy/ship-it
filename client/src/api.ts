/** Minimal fetch wrapper for the Ship It API. */

export interface ApiErrorBody {
  error: { code: string; message: string };
}

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export async function api<T = unknown>(
  path: string,
  options: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: options.method || 'GET',
    headers: options.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 204) return undefined as T;
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = (data as ApiErrorBody | null)?.error;
    throw new ApiRequestError(res.status, err?.code || 'UNKNOWN', err?.message || `Request failed (${res.status})`);
  }
  return data as T;
}

/** Public runtime config exposed by the server (only VITE_ values). */
export interface PublicConfig {
  appName: string;
  previewOrigin: string;
  supabaseUrl: string;
  supabasePublishableKey: string;
  authProvider: 'mock' | 'supabase';
  platformAiEnabled: boolean;
}

let cachedConfig: PublicConfig | null = null;
export async function getConfig(): Promise<PublicConfig> {
  if (cachedConfig) return cachedConfig;
  cachedConfig = await api<PublicConfig>('/api/config');
  return cachedConfig;
}