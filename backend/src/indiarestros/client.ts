import { RequestRateLimiter } from './request-rate-limiter';
import type {
  IndiaRestrosRestaurantListResponse,
  IndiaRestrosRestaurantDetail,
  IndiaRestrosPlacesResponse,
} from './types';

export interface IndiaRestrosClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  rateLimitPerMinute?: number;
  rateLimiter?: RequestRateLimiter;
}

export type IndiaRestrosUsageSnapshot = {
  logicalRequests: number;
  requestCount: number;
  retryCount: number;
  rateLimitResponses: number;
  operations: Record<string, number>;
  observedHeaders: Record<string, string>;
};

export class IndiaRestrosClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly rateLimiter: RequestRateLimiter;
  private logicalRequests = 0;
  private requestCount = 0;
  private retryCount = 0;
  private rateLimitResponses = 0;
  private readonly operations = new Map<string, number>();
  private readonly observedHeaders = new Map<string, string>();

  constructor(options: IndiaRestrosClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? 'https://indiarestros.com/api/v1';
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 1000;
    this.rateLimiter = options.rateLimiter ?? new RequestRateLimiter(options.rateLimitPerMinute ?? 120);
  }

  private enforceRateLimit(): Promise<void> {
    return this.rateLimiter.acquire();
  }

  private recordResponseHeaders(headers: Headers): void {
    for (const [name, value] of headers) {
      const lowerName = name.toLowerCase();
      if (
        lowerName === 'ratelimit-policy' ||
        lowerName === 'retry-after' ||
        lowerName.includes('ratelimit') ||
        lowerName.includes('quota') ||
        lowerName.includes('cost')
      ) {
        this.observedHeaders.set(lowerName, value);
      }
    }
  }

  private async fetchWithRetry<T>(url: string, operation: string): Promise<T> {
    this.logicalRequests++;
    this.operations.set(operation, (this.operations.get(operation) ?? 0) + 1);
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0) this.retryCount++;
      await this.enforceRateLimit();
      this.requestCount++;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await fetch(url, {
          signal: controller.signal,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'Cafetch/1.0 (+https://cafetch.app)',
          },
        });

        clearTimeout(timeoutId);
        this.recordResponseHeaders(response.headers);

        if (response.status === 429) {
          this.rateLimitResponses++;
          const retryAfter = response.headers.get('Retry-After');
          const waitMs = retryAfter
            ? Number(retryAfter) * 1000
            : this.retryDelayMs * Math.pow(2, attempt);
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }

        if (!response.ok) {
          throw new Error(
            `IndiaRestros API error: ${response.status} ${response.statusText} for ${url}`
          );
        }

        const data = (await response.json()) as T;
        return data;
      } catch (error) {
        clearTimeout(timeoutId);
        lastError = error instanceof Error ? error : new Error(String(error));

        if (attempt < this.maxRetries) {
          const delay = this.retryDelayMs * Math.pow(2, attempt);
          await new Promise((resolve) => setTimeout(resolve, delay));
        }
      }
    }

    throw lastError ?? new Error('Max retries exceeded');
  }

  async searchRestaurants(params: {
    city?: string;
    kind?: string;
    locality?: string;
    q?: string;
    lat?: number;
    lon?: number;
    radius_m?: number;
    cuisine?: string;
    diet?: string;
    brand?: string;
    open_now?: boolean;
    limit?: number;
    offset?: number;
    format?: 'json' | 'csv';
  }): Promise<IndiaRestrosRestaurantListResponse> {
    const searchParams = new URLSearchParams();

    if (params.city) searchParams.set('city', params.city);
    if (params.kind) searchParams.set('kind', params.kind);
    if (params.locality) searchParams.set('locality', params.locality);
    if (params.q) searchParams.set('q', params.q);
    if (params.lat !== undefined) searchParams.set('lat', String(params.lat));
    if (params.lon !== undefined) searchParams.set('lon', String(params.lon));
    if (params.radius_m !== undefined)
      searchParams.set('radius_m', String(params.radius_m));
    if (params.cuisine) searchParams.set('cuisine', params.cuisine);
    if (params.diet) searchParams.set('diet', params.diet);
    if (params.brand) searchParams.set('brand', params.brand);
    if (params.open_now) searchParams.set('open_now', 'true');
    if (params.limit !== undefined)
      searchParams.set('limit', String(params.limit));
    if (params.offset !== undefined)
      searchParams.set('offset', String(params.offset));
    if (params.format) searchParams.set('format', params.format);

    const url = `${this.baseUrl}/restaurants?${searchParams.toString()}`;
    return this.fetchWithRetry<IndiaRestrosRestaurantListResponse>(url, 'searchRestaurants');
  }

  async getRestaurant(
    id: string
  ): Promise<IndiaRestrosRestaurantDetail> {
    const url = `${this.baseUrl}/restaurants/${encodeURIComponent(id)}`;
    return this.fetchWithRetry<IndiaRestrosRestaurantDetail>(url, 'getRestaurant');
  }

  async listPlaces(params: {
    type: 'state' | 'city' | 'locality';
    parent?: string;
    limit?: number;
  }): Promise<IndiaRestrosPlacesResponse> {
    const searchParams = new URLSearchParams();
    searchParams.set('type', params.type);
    if (params.parent) searchParams.set('parent', params.parent);
    if (params.limit !== undefined)
      searchParams.set('limit', String(params.limit));

    const url = `${this.baseUrl}/places?${searchParams.toString()}`;
    return this.fetchWithRetry<IndiaRestrosPlacesResponse>(url, 'listPlaces');
  }

  getUsageSnapshot(): IndiaRestrosUsageSnapshot {
    return {
      logicalRequests: this.logicalRequests,
      requestCount: this.requestCount,
      retryCount: this.retryCount,
      rateLimitResponses: this.rateLimitResponses,
      operations: Object.fromEntries(this.operations),
      observedHeaders: Object.fromEntries(this.observedHeaders),
    };
  }
}

export type IndiaRestrosClientLike = Pick<
  IndiaRestrosClient,
  'searchRestaurants' | 'getRestaurant' | 'listPlaces'
>;

export function createIndiaRestrosClient(
  options?: IndiaRestrosClientOptions
): IndiaRestrosClient {
  return new IndiaRestrosClient(options);
}