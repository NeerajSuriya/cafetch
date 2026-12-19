import test from 'node:test';
import assert from 'node:assert/strict';
import { IndiaRestrosClient } from '../../src/indiarestros/client';
import { fixtureListResponse, fixtureRestaurantDetail } from './fixtures';

const originalFetch = global.fetch;

function createMockFetch(responses: Map<string, unknown>) {
  return async (url: string) => {
    const match = responses.get(url);
    if (!match) {
      throw new Error(`No mock response for URL: ${url}`);
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => match,
    } as Response;
  };
}

test('IndiaRestrosClient searches restaurants with correct parameters', async () => {
  const responses = new Map([
    [
      'https://indiarestros.com/api/v1/restaurants?city=chennai&kind=cafe&limit=10&offset=0',
      fixtureListResponse,
    ],
  ]);

  global.fetch = createMockFetch(responses);
  const client = new IndiaRestrosClient({ baseUrl: 'https://indiarestros.com/api/v1' });

  const result = await client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 10, offset: 0 });

  assert.equal(result.count, 1);
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].name, 'Soroco House');

  global.fetch = originalFetch;
});

test('IndiaRestrosClient gets restaurant detail by ID', async () => {
  const responses = new Map([
    [
      'https://indiarestros.com/api/v1/restaurants/IRR-TEST123456',
      fixtureRestaurantDetail,
    ],
  ]);

  global.fetch = createMockFetch(responses);
  const client = new IndiaRestrosClient({ baseUrl: 'https://indiarestros.com/api/v1' });

  const result = await client.getRestaurant('IRR-TEST123456');

  assert.equal(result.id, 'IRR-TEST123456');
  assert.equal(result.name, 'Soroco House');
  assert.equal(result.lat, 13.083173);
  assert.equal(result.lon, 80.208870);

  global.fetch = originalFetch;
});

test('IndiaRestrosClient handles rate limit (429) with Retry-After', async () => {
  let callCount = 0;

  global.fetch = async () => {
    callCount++;
    if (callCount === 1) {
      return {
        ok: false,
        status: 429,
        headers: new Headers({ 'Retry-After': '1' }),
        json: async () => ({}),
      } as Response;
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => fixtureListResponse,
    } as Response;
  };

  const client = new IndiaRestrosClient({
    baseUrl: 'https://indiarestros.com/api/v1',
    maxRetries: 2,
    retryDelayMs: 50,
  });

  const result = await client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 10 });
  assert.equal(callCount, 2);
  assert.equal(result.count, 1);

  global.fetch = originalFetch;
});

test('IndiaRestrosClient respects timeout', async () => {
  global.fetch = async () => {
    await new Promise((resolve) => setTimeout(resolve, 200));
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => fixtureListResponse,
    } as Response;
  };

  const client = new IndiaRestrosClient({
    baseUrl: 'https://indiarestros.com/api/v1',
    timeoutMs: 50,
    maxRetries: 0,
  });

  try {
    await client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 10 });
    assert.fail('Should have thrown timeout error');
  } catch (error) {
    assert.ok(error instanceof Error);
    assert.match(error.message, /timeout|aborted/i);
  }

  global.fetch = originalFetch;
});

test('IndiaRestrosClient retries on network error', async () => {
  let callCount = 0;
  global.fetch = async () => {
    callCount++;
    if (callCount < 2) {
      throw new Error('Network error');
    }
    return {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      json: async () => fixtureListResponse,
    } as Response;
  };

  const client = new IndiaRestrosClient({
    baseUrl: 'https://indiarestros.com/api/v1',
    maxRetries: 3,
    retryDelayMs: 10,
  });

  const result = await client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 10 });
  assert.equal(callCount, 2);
  assert.equal(result.count, 1);

  global.fetch = originalFetch;
});

test('IndiaRestrosClient records request usage and rate-limit headers', async () => {
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers({
      'Content-Type': 'application/json',
      'RateLimit-Policy': '120;w=60',
      'X-RateLimit-Limit': '120',
      'X-RateLimit-Remaining': '119',
      'X-RateLimit-Reset': '60',
    }),
    json: async () => fixtureListResponse,
  }) as Response;

  const client = new IndiaRestrosClient({ maxRetries: 0 });
  await client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 10 });
  assert.deepEqual(client.getUsageSnapshot(), {
    logicalRequests: 1,
    requestCount: 1,
    retryCount: 0,
    rateLimitResponses: 0,
    operations: { searchRestaurants: 1 },
    observedHeaders: {
      'ratelimit-policy': '120;w=60',
      'x-ratelimit-limit': '120',
      'x-ratelimit-remaining': '119',
      'x-ratelimit-reset': '60',
    },
  });

  global.fetch = originalFetch;
});

test('IndiaRestrosClient lists places', async () => {
  const mockPlaces = {
    results: [
      { id: 'PL-1', type: 'city', name: 'Chennai', slug: 'chennai', state: 'Tamil Nadu', state_slug: 'tamil-nadu', count: 53760 },
    ],
  };

  const responses = new Map([
    ['https://indiarestros.com/api/v1/places?type=city&limit=100', mockPlaces],
  ]);

  global.fetch = createMockFetch(responses);
  const client = new IndiaRestrosClient({ baseUrl: 'https://indiarestros.com/api/v1' });

  const result = await client.listPlaces({ type: 'city', limit: 100 });

  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].name, 'Chennai');

  global.fetch = originalFetch;
});