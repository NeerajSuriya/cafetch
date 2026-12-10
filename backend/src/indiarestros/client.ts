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
}

export class IndiaRestrosClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly rateLimitPerMinute: number;
  private requestTimestamps: number[] = [];

  constructor(options: IndiaRestrosClientOptions = {}) {
    this.baseUrl = options.baseUrl ?? 'https://indiarestros.com/api/v1';
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryDelayMs = options.retryDelayMs ?? 1000;
    this.rateLimitPerMinute = options.rateLimitPerMinute ?? 120;
  }

  private async enforceRateLimit(): Promise<void> {
    const now = Date.now();
    this.requestTimestamps = this.requestTimestamps.filter(
      (ts) => now - ts < 60000
    );

    if (this.requestTimestamps.length >= this.rateLimitPerMinute) {
      const oldest = this.requestTimestamps[0];
      if (oldest !== undefined) {
        const waitMs = 60000 - (now - oldest) + 100;
        await new Promise((resolve) => setTimeout(resolve, waitMs));
      }
    }

    this.requestTimestamps.push(Date.now());
  }

  private async fetchWithRetry<T>(url: string): Promise<T> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      await this.enforceRateLimit();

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

        if (response.status === 429) {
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
    return this.fetchWithRetry<IndiaRestrosRestaurantListResponse>(url);
  }

  async getRestaurant(
    id: string
  ): Promise<IndiaRestrosRestaurantDetail> {
    const url = `${this.baseUrl}/restaurants/${encodeURIComponent(id)}`;
    return this.fetchWithRetry<IndiaRestrosRestaurantDetail>(url);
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
    return this.fetchWithRetry<IndiaRestrosPlacesResponse>(url);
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