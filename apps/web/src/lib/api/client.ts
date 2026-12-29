import type { ApiResponse } from '@/lib/types/api';

const DEFAULT_API_BASE = 'http://localhost:4000/api';
const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// Kept strictly in JS memory (never localStorage or sessionStorage).
let inMemoryCsrfToken: string | null = null;

export function setCsrfToken(token: string | null): void {
  inMemoryCsrfToken = token;
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken;
}

/**
 * Normalizes NEXT_PUBLIC_API_URL so callers can pass either:
 * - http://localhost:4000/api
 * - http://localhost:4000
 * - http://localhost:4000/api/
 */
export function getApiBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (!raw) return DEFAULT_API_BASE;
  const trimmed = raw.replace(/\/+$/, '');
  return trimmed.endsWith('/api') ? trimmed : `${trimmed}/api`;
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isEndpointMissing(): boolean {
    return this.status === 404 && this.code === 'NOT_FOUND';
  }

  get isNetworkError(): boolean {
    return this.status === 0;
  }
}

export interface ApiEnvelopeResult<T> {
  data: T;
  meta?: Record<string, unknown>;
}

export async function apiFetch<T>(
  path: string,
  options?: RequestInit,
): Promise<ApiEnvelopeResult<T>> {
  const baseUrl = getApiBaseUrl();
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = `${baseUrl}${normalizedPath}`;

  const method = (options?.method ?? 'GET').toUpperCase();
  const shouldAttachCsrf = STATE_CHANGING_METHODS.has(method) && Boolean(inMemoryCsrfToken);

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      credentials: 'include',
      cache: 'no-store',
      headers: {
        ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
        ...(shouldAttachCsrf && inMemoryCsrfToken ? { 'X-CSRF-Token': inMemoryCsrfToken } : {}),
        ...options?.headers,
      },
    });
  } catch (networkErr) {
    throw new ApiClientError(
      0,
      'NETWORK_ERROR',
      networkErr instanceof Error
        ? `Unable to reach the SecureLens API at ${baseUrl}. Ensure the backend server is running.`
        : 'Network request failed.',
    );
  }

  let body: ApiResponse<T> | null = null;
  const contentType = response.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    try {
      body = (await response.json()) as ApiResponse<T>;
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    if (body && body.success === false && body.error) {
      throw new ApiClientError(
        response.status,
        body.error.code || `HTTP_${response.status}`,
        body.error.message || `Request failed with status ${response.status}.`,
        body.error.details,
      );
    }
    throw new ApiClientError(
      response.status,
      `HTTP_${response.status}`,
      `Request failed with status ${response.status}.`,
    );
  }

  if (!body || body.success !== true) {
    throw new ApiClientError(
      response.status,
      'INVALID_RESPONSE',
      'Received an unexpected response format from the SecureLens API.',
    );
  }

  return { data: body.data, meta: body.meta };
}
