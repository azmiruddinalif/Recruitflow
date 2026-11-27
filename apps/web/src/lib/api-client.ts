import type { ApiErrorResponse, ApiResponse, ApiSuccessResponse } from '@recruitflow/types';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly errors: Array<{ field?: string; message: string; code?: string }>;

  constructor(message: string, statusCode = 500, errors: ApiErrorResponse['errors'] = []) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.errors = errors;
  }
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  organizationId?: string;
  params?: Record<string, string | number | boolean | undefined>;
}

// The browser always talks to its own origin (`/api/v1`), in dev and in
// production alike. `next.config.mjs` rewrites that path to the real API
// (NEXT_PUBLIC_API_URL, e.g. the Render service). Keeping requests
// same-origin makes the session cookie first-party, so login keeps working
// in browsers that block third-party cookies (Safari, Brave, Chrome
// incognito). Server-side code has no origin to resolve a relative URL
// against, so it calls the API directly.
const BACKEND_API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1').replace(
  /\/$/,
  '',
);
const API_BASE = typeof window === 'undefined' ? BACKEND_API_URL : '/api/v1';

export async function apiRequest<T>(
  endpoint: string,
  options: RequestOptions = {},
): Promise<ApiSuccessResponse<T>> {
  const { body, organizationId, params, headers: customHeaders, ...rest } = options;

  const cleanEndpoint = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  let url = `${API_BASE}${cleanEndpoint}`;

  if (params) {
    const searchParams = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== '') {
        searchParams.set(key, String(value));
      }
    });
    const qs = searchParams.toString();
    if (qs) url += `?${qs}`;
  }

  const headers = new Headers(customHeaders);
  if (!(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // The backend's OrganizationGuard already resolves the active organization from
  // the Better Auth session cookie (updated via POST /organizations/switch), so no
  // client-side header is required for correct tenant scoping. This is only an
  // explicit override for callers that need to target a non-default org.
  if (organizationId) {
    headers.set('X-Organization-Id', organizationId);
  }

  const response = await fetch(url, {
    ...rest,
    headers,
    credentials: 'include',
    body:
      body === undefined
        ? undefined
        : body instanceof FormData
          ? body
          : JSON.stringify(body),
  });

  const payload = (await response.json().catch(() => null)) as ApiResponse<T> | null;

  if (!response.ok || (payload && payload.success === false)) {
    // The API always answers with a JSON envelope, even for its own 500s. A
    // non-JSON 5xx therefore came from the hosting layer instead (e.g. Render
    // waking the service from sleep), so tell the user to retry shortly.
    const errMsg =
      (payload && 'message' in payload && payload.message) ||
      (response.status >= 500
        ? 'The server is starting up. This can take up to a minute after a period of inactivity. Please try again shortly.'
        : `Request failed with status ${response.status}`);
    const errList = payload && 'errors' in payload && Array.isArray(payload.errors) ? payload.errors : [];
    throw new ApiClientError(errMsg, response.status, errList);
  }

  if (payload && payload.success === true) {
    return payload;
  }

  return {
    success: true,
    message: 'OK',
    data: (payload as unknown as T) ?? ({} as T),
  };
}

export const apiClient = {
  get: <T>(endpoint: string, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'GET' }),
  post: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'POST', body }),
  patch: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'PATCH', body }),
  put: <T>(endpoint: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'PUT', body }),
  delete: <T>(endpoint: string, options?: RequestOptions) =>
    apiRequest<T>(endpoint, { ...options, method: 'DELETE' }),
};
