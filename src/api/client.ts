import AsyncStorage from '@react-native-async-storage/async-storage';

export type HealthResponse = {
  status: 'ok';
};

export type CafePhotoSummary = {
  imageUrl: string;
  thumbnailUrl: string | null;
  isPrimary?: boolean;
};

export type EditorialTag = {
  id: string;
  slug: string;
  label: string;
};

export type CafeBranch = {
  id: string;
  cafe: {
    id: string;
    name: string;
  };
  branchName: string | null;
  googlePlaceId?: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  ratingValue: number | null;
  reviewCount: number | null;
  priceLevel: number | null;
  costForTwoInr: number | null;
  parkingAvailable: boolean | null;
  openingHours: unknown;
  amenities: string[];
  editorialSummary: string | null;
  featured: boolean;
  primaryPhoto: CafePhotoSummary | null;
  photos: CafePhotoSummary[];
  tags: EditorialTag[];
  moderation?: {
    globalVisibility: 'visible' | 'hidden';
    coverImageUrl: string | null;
  };
};

export type Photo = {
  id: string;
  imageUrl: string;
  thumbnailUrl: string | null;
  sourceName: string;
  sourceUrl: string;
  attributionText: string | null;
  attributionUrl: string | null;
  licenseText: string | null;
  licenseUrl: string | null;
  position: number;
  isPrimary: boolean;
};

export type ListCafesResponse = {
  data: CafeBranch[];
  pagination: {
    page: number;
    pageSize: number;
    total: string;
    totalPages: string;
    hasPrevious?: boolean;
    hasNext?: boolean;
  };
};

export type CafeDetailResponse = {
  data: CafeBranch & {
    photos: Photo[];
    tags: EditorialTag[];
  };
};

export type ApiErrorResponse = {
  error: {
    code: 'invalid_request' | 'not_found' | 'internal_error';
    message: string;
  };
};

export type ListCafesParameters = {
  page?: number;
  pageSize?: number;
  city?: string;
  area?: string;
  q?: string;
  minRating?: number;
  priceLevel?: 1 | 2 | 3 | 4;
  maxPriceLevel?: 1 | 2 | 3 | 4;
  parking?: boolean;
  tags?: string;
  openNow?: boolean;
  maxDistanceKm?: number;
  latitude?: number;
  longitude?: number;
  sortBy?: 'recommended' | 'nearest' | 'highest-rated' | 'budget-low' | 'budget-high';
  ids?: string;
  minLatitude?: number;
  maxLatitude?: number;
  minLongitude?: number;
  maxLongitude?: number;
};

type QueryParameters = Record<string, string | number | boolean | undefined>;

export class ApiConfigurationError extends Error {
  constructor() {
    super('EXPO_PUBLIC_API_BASE_URL must be a valid HTTP(S) URL without credentials, query parameters, or fragments.');
    this.name = 'ApiConfigurationError';
  }
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message = `Request failed (HTTP ${status}).`) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class ApiNetworkError extends ApiError {
  readonly cause: unknown;

  constructor(cause?: unknown) {
    super(0, 'Unable to reach the API.');
    this.name = 'ApiNetworkError';
    this.cause = cause;
  }
}

export class ApiTimeoutError extends ApiError {
  constructor() {
    super(0, 'The API request timed out.');
    this.name = 'ApiTimeoutError';
  }
}

function errorDetails(error: unknown) {
  if (error instanceof Error) {
    return { name: error.name, message: error.message, stack: error.stack };
  }

  return { value: String(error) };
}

function logApiFailure(error: unknown, path: string, url?: string): void {
  const details = { path, ...(url ? { url } : {}) };

  if (error instanceof ApiConfigurationError) {
    console.error('[Cafetch API] configuration error', details);
    return;
  }

  if (error instanceof ApiTimeoutError) {
    console.error('[Cafetch API] network timeout', details);
    return;
  }

  if (error instanceof ApiNetworkError) {
    console.error('[Cafetch API] network failure', {
      ...details,
      cause: errorDetails(error.cause),
    });
    return;
  }

  if (error instanceof ApiError) {
    console.error('[Cafetch API] backend error', { ...details, status: error.status });
    return;
  }

  console.error('[Cafetch API] unexpected client error', { ...details, cause: errorDetails(error) });
}

const requestTimeoutMs = 15_000;
const requestRetryCount = 2;
const requestRetryDelayMs = 1_000;
const responseCacheTtlMs = 30_000;
const responseCacheLimit = 6;
const responseCache = new Map<string, { expiresAt: number; value: unknown }>();
const pendingRequests = new Map<string, Promise<unknown>>();
const AUTH_TOKEN_KEY = 'cafetch.user-session-token';

export function clearApiCache(): void {
  responseCache.clear();
}

export type CafeUser = { id: string; username: string };
export type AuthResponse = { data: { user: CafeUser; token: string; expiresAt: string } };
export type ReportReason = 'not-suitable' | 'incorrect-cover' | 'incorrect-information' | 'permanently-closed' | 'other';

async function authToken() {
  try { return await AsyncStorage.getItem(AUTH_TOKEN_KEY); } catch { return null; }
}

async function fetchWithTimeout(url: string, init?: RequestInit): Promise<Response> {
  const controller = typeof AbortController === 'undefined' ? undefined : new AbortController();
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  try {
    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller?.abort();
        reject(new ApiTimeoutError());
      }, requestTimeoutMs);
    });

    return await Promise.race([fetch(url, { ...init, ...(controller ? { signal: controller.signal } : {}) }), timeout]);
  } catch (error) {
    if (error instanceof ApiTimeoutError) {
      throw error;
    }
    throw new ApiNetworkError(error);
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId);
    }
  }
}

function isRetryableRequestError(error: unknown): boolean {
  return (
    error instanceof ApiNetworkError ||
    error instanceof ApiTimeoutError ||
    (error instanceof ApiError && [502, 503, 504].includes(error.status))
  );
}

function retryDelay(attempt: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, requestRetryDelayMs * 2 ** attempt);
  });
}

export function getApiBaseUrl(value = process.env.EXPO_PUBLIC_API_BASE_URL): string {
  if (!value?.trim()) {
    throw new ApiConfigurationError();
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ApiConfigurationError();
  }

  if (
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    throw new ApiConfigurationError();
  }

  return url.toString().replace(/\/+$/, '');
}

export function buildApiUrl(
  path: string,
  query?: QueryParameters,
  baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL
): string {
  const url = new URL(`${getApiBaseUrl(baseUrl)}/${path}`);

  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) {
      url.searchParams.set(key, String(value));
    }
  }

  return url.toString();
}

async function get<T>(path: string, query?: QueryParameters, cacheTtlMs = 0): Promise<T> {
  let url: string;
  try {
    url = buildApiUrl(path, query);
  } catch (error) {
    logApiFailure(error, path);
    throw error;
  }

  const now = Date.now();
  const cached = responseCache.get(url);

  if (cacheTtlMs > 0 && cached && cached.expiresAt > now) {
    responseCache.delete(url);
    responseCache.set(url, cached);
    return cached.value as T;
  }
  if (cached) {
    responseCache.delete(url);
  }

  const pending = pendingRequests.get(url);
  if (pending) {
    return pending as Promise<T>;
  }

  const request = (async () => {
    for (let attempt = 0; attempt <= requestRetryCount; attempt += 1) {
      try {
        const response = await fetchWithTimeout(url);
        if (!response.ok) {
          throw new ApiError(response.status);
        }

        try {
          const value = (await response.json()) as T;
          return value;
        } catch {
          throw new ApiError(response.status, 'The API returned an invalid response.');
        }
      } catch (error) {
        if (!isRetryableRequestError(error) || attempt === requestRetryCount) {
          throw error;
        }

        await retryDelay(attempt);
      }
    }

    throw new ApiNetworkError();
  })();

  pendingRequests.set(url, request);

  try {
    const value = await request;
    if (cacheTtlMs > 0) {
      responseCache.delete(url);
      responseCache.set(url, { expiresAt: Date.now() + cacheTtlMs, value });
      while (responseCache.size > responseCacheLimit) {
        const oldest = responseCache.keys().next().value;
        if (oldest === undefined) break;
        responseCache.delete(oldest);
      }
    }
    return value;
  } catch (error) {
    logApiFailure(error, path, url);
    throw error;
  } finally {
    pendingRequests.delete(url);
  }
}

async function mutate<T>(path: string, method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<T> {
  let url: string;
  try { url = buildApiUrl(path); } catch (error) { logApiFailure(error, path); throw error; }
  const token = await authToken();
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetchWithTimeout(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data?.error?.message || `Request failed (HTTP ${response.status}).`);
  return data as T;
}

async function saveAuthResponse(response: AuthResponse) {
  await AsyncStorage.setItem(AUTH_TOKEN_KEY, response.data.token);
  return response.data;
}

function normalizeListBranch(branch: CafeBranch): CafeBranch {
  const photos = Array.isArray(branch.photos) && branch.photos.length > 0
    ? branch.photos
    : branch.primaryPhoto
      ? [branch.primaryPhoto]
      : [];

  return { ...branch, photos };
}

async function listAllCafes(parameters: Omit<ListCafesParameters, 'page' | 'pageSize'> = {}): Promise<CafeBranch[]> {
  const cafesById = new Map<string, CafeBranch>();
  let page = 1;
  let totalPages = 1;

  do {
    const response = await api.listCafes({ ...parameters, page, pageSize: 100 });
    for (const cafe of response.data) cafesById.set(cafe.id, cafe);
    totalPages = Math.max(1, Number(response.pagination.totalPages) || 1);
    page += 1;
  } while (page <= totalPages);

  return [...cafesById.values()];
}

export const api = {
  getHealth: () => get<HealthResponse>('health'),
  listCafes: async (parameters: ListCafesParameters = {}) => {
    const response = await get<ListCafesResponse>('v1/cafes', parameters, responseCacheTtlMs);
    return { ...response, data: response.data.map(normalizeListBranch) };
  },
  listAllCafes,
  getCafe: (id: string) =>
    get<CafeDetailResponse>(`v1/cafes/${encodeURIComponent(id)}`, undefined, responseCacheTtlMs),
  register: async (username: string, password: string) => saveAuthResponse(await mutate<AuthResponse>('v1/auth/register', 'POST', { username, password })),
  login: async (username: string, password: string) => saveAuthResponse(await mutate<AuthResponse>('v1/auth/login', 'POST', { username, password })),
  logout: async () => { try { await mutate('v1/auth/logout', 'DELETE'); } catch {} try { await AsyncStorage.removeItem(AUTH_TOKEN_KEY); } catch {} },
  me: () => mutate<{ data: { user: CafeUser } }>('v1/auth/me', 'GET'),
  listHiddenCafeIds: () => mutate<{ data: string[] }>('v1/me/hides', 'GET'),
  hideCafe: (id: string) => mutate<{ data: { hidden: boolean } }>(`v1/me/hides/${encodeURIComponent(id)}`, 'POST'),
  unhideCafe: (id: string) => mutate<{ data: { hidden: boolean } }>(`v1/me/hides/${encodeURIComponent(id)}`, 'DELETE'),
  reportCafe: (id: string, reason: ReportReason, details?: string) => mutate<{ data: { id: string; status: string } }>(`v1/cafes/${encodeURIComponent(id)}/reports`, 'POST', { reason, details }),
};
