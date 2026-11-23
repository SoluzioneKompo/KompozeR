/** Shared HTTP wrapper that normalizes API calls and error handling. */
import { ApiError, type ApiErrorResponse } from '@/types/api';

const BASE_URL = '/api';

function getToken(): string | null {
  return localStorage.getItem('kompozer_token');
}

/** JSON content type by default; pass json=false for FormData (the browser sets the multipart boundary). */
function buildHeaders(extra?: Record<string, string>, json = true): HeadersInit {
  const headers: Record<string, string> = {
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...extra,
  };

  const token = getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  return headers;
}

async function handleResponse<T>(res: Response): Promise<T> {
  if (res.ok) {
    if (res.status === 204) {
      return undefined as T;
    }
    return res.json() as Promise<T>;
  }

  throw await toApiError(res);
}

async function toApiError(res: Response): Promise<ApiError> {
  let errorBody: ApiErrorResponse | null = null;
  try {
    errorBody = (await res.json()) as ApiErrorResponse;
  } catch {
    // non-JSON error body
  }

  return new ApiError(
    errorBody?.error?.code ?? 'UNKNOWN_ERROR',
    errorBody?.error?.message ?? `HTTP ${res.status}`,
    res.status,
    errorBody?.error?.details,
  );
}

async function request<T>(
  path: string,
  init: RequestInit,
  handle: (res: Response) => Promise<T> = handleResponse,
): Promise<T> {
  try {
    const res = await fetch(`${BASE_URL}${path}`, init);
    return handle(res);
  } catch (error) {
    if (error instanceof ApiError) {
      throw error;
    }

    throw new ApiError(
      'NETWORK_ERROR',
      'Servizio non raggiungibile. Verifica che API Gateway sia avviato su localhost:3000.',
      0,
    );
  }
}

export const http = {
  async get<T>(path: string): Promise<T> {
    return request<T>(path, {
      method: 'GET',
      headers: buildHeaders(),
    });
  },

  async post<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, {
      method: 'POST',
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  },

  async put<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, {
      method: 'PUT',
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  },

  async patch<T>(path: string, body?: unknown): Promise<T> {
    return request<T>(path, {
      method: 'PATCH',
      headers: buildHeaders(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  },

  async delete<T>(path: string): Promise<T> {
    return request<T>(path, {
      method: 'DELETE',
      headers: buildHeaders(),
    });
  },

  /** Multipart upload; the response is JSON like any other call. */
  async upload<T>(path: string, formData: FormData): Promise<T> {
    return request<T>(path, {
      method: 'POST',
      headers: buildHeaders(undefined, false),
      body: formData,
    });
  },

  /** Binary download; the filename comes from Content-Disposition when present. */
  async download(path: string): Promise<{ blob: Blob; filename: string | null }> {
    return request(path, { method: 'GET', headers: buildHeaders(undefined, false) }, async (res) => {
      if (!res.ok) throw await toApiError(res);
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? null;
      return { blob: await res.blob(), filename };
    });
  },
};
