import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ApiConfigurationError,
  ApiError,
  ApiNetworkError,
  ApiTimeoutError,
  api,
  buildApiUrl,
  clearApiCache,
  getApiBaseUrl,
} from './client.ts';

const originalBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
const originalFetch = globalThis.fetch;

function withBaseUrl(baseUrl) {
  process.env.EXPO_PUBLIC_API_BASE_URL = baseUrl;
}

test('builds normalized URLs and encodes list queries', () => {
  assert.equal(
    buildApiUrl(
      'v1/cafes',
      { city: 'Chennai & Co', area: 'T. Nagar', minRating: 4.5, parking: false },
      'https://api.example.test/'
    ),
    'https://api.example.test/v1/cafes?city=Chennai+%26+Co&area=T.+Nagar&minRating=4.5&parking=false'
  );
});

test('parses JSON responses and safely encodes cafe IDs', async () => {
  withBaseUrl('https://api.example.test/');
  let requestedUrl = '';
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ data: { photos: [], tags: [] } }), { status: 200 });
  };

  const response = await api.getCafe('id/with?reserved');

  assert.deepEqual(response, { data: { photos: [], tags: [] } });
  assert.equal(requestedUrl, 'https://api.example.test/v1/cafes/id%2Fwith%3Freserved');
});

test('resolves personally hidden café details with an ID-filtered catalogue request', async () => {
  withBaseUrl('https://profile.example.test');
  let requestedUrl = '';
  globalThis.fetch = async (input) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 100, total: '0', totalPages: '0' } }), { status: 200 });
  };

  await api.listCafes({ ids: 'branch-1,branch-2', pageSize: 100 });

  assert.equal(requestedUrl, 'https://profile.example.test/v1/cafes?ids=branch-1%2Cbranch-2&pageSize=100');
});

test('normalizes deployed catalogue rows that omit photo summaries', async () => {
  withBaseUrl('https://catalogue-shape.example');
  globalThis.fetch = async () => new Response(JSON.stringify({
    data: [{
      id: 'branch-1',
      primaryPhoto: { imageUrl: 'https://images.example/cover.jpg', thumbnailUrl: null },
    }],
    pagination: { page: 1, pageSize: 100, total: '1', totalPages: '1' },
  }), { status: 200 });

  const response = await api.listCafes();

  assert.deepEqual(response.data[0].photos, [response.data[0].primaryPhoto]);
});

test('deduplicates and briefly caches identical catalogue requests', async () => {
  withBaseUrl('https://cache-test.example');
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: '0', totalPages: '0' } }), {
      status: 200,
    });
  };

  await Promise.all([api.listCafes(), api.listCafes()]);
  await api.listCafes();

  assert.equal(requests, 1);
});

test('clears cached catalogue responses when requested', async () => {
  withBaseUrl('https://cache-clear.example');
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(JSON.stringify({ data: [], pagination: { page: 1, pageSize: 20, total: '0', totalPages: '0' } }), {
      status: 200,
    });
  };

  await api.listCafes();
  await api.listCafes();
  clearApiCache();
  await api.listCafes();

  assert.equal(requests, 2);
});

test('does not attach a JSON body header to bodyless mutations', async () => {
  withBaseUrl('https://mutation-header.example');
  let requestInit;
  globalThis.fetch = async (_input, init) => {
    requestInit = init;
    return new Response(JSON.stringify({ data: { hidden: false } }), { status: 200 });
  };

  await api.unhideCafe('branch-1');

  assert.equal(requestInit.method, 'DELETE');
  assert.equal(requestInit.body, undefined);
  assert.equal(requestInit.headers['Content-Type'], undefined);
});

test('retries transient failures for a cold-starting API', async () => {
  withBaseUrl('https://cold-start.example');
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    if (requests < 3) {
      throw new Error('service is starting');
    }
    return new Response(JSON.stringify({ status: 'ok' }), { status: 200 });
  };

  assert.deepEqual(await api.getHealth(), { status: 'ok' });
  assert.equal(requests, 3);
});

test('loads every catalogue page and removes duplicate branch IDs', async () => {
  withBaseUrl('https://all-pages.example');
  const requestedUrls = [];
  globalThis.fetch = async (input) => {
    const url = String(input);
    requestedUrls.push(url);
    const page = new URL(url).searchParams.get('page');
    const data = page === '1' ? [{ id: '1' }, { id: '2' }] : [{ id: '2' }, { id: '3' }];
    return new Response(JSON.stringify({
      data,
      pagination: { page, pageSize: 100, total: '150', totalPages: '2' },
    }), { status: 200 });
  };

  const cafes = await api.listAllCafes({ city: 'Chennai' });

  assert.deepEqual(cafes.map(({ id }) => id), ['1', '2', '3']);
  assert.equal(requestedUrls.length, 2);
  assert.ok(requestedUrls.every((url) => url.includes('pageSize=100')));
});

test('validates base URLs and rejects unsafe configuration', () => {
  assert.equal(getApiBaseUrl('http://localhost:8080/'), 'http://localhost:8080');
  assert.equal(getApiBaseUrl('https://api.example.test///'), 'https://api.example.test');

  for (const value of ['not a URL', 'ftp://api.example.test', 'https://user:password@api.example.test']) {
    assert.throws(() => getApiBaseUrl(value), ApiConfigurationError);
  }

  const baseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  delete process.env.EXPO_PUBLIC_API_BASE_URL;
  assert.throws(() => getApiBaseUrl(), ApiConfigurationError);
  withBaseUrl(baseUrl);
});

test('throws non-sensitive typed errors for API, network, and timeout failures', async () => {
  withBaseUrl('https://api.example.test');
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'secret' } }), { status: 404 });

  await assert.rejects(api.getHealth(), (error) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 404);
    assert.equal(error.message, 'Request failed (HTTP 404).');
    return true;
  });

  globalThis.fetch = async () => {
    throw new Error('connection details');
  };
  await assert.rejects(api.getHealth(), ApiNetworkError);

  const setTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback) => setTimeout(callback, 0);
  globalThis.fetch = () => new Promise(() => {});
  await assert.rejects(api.getHealth(), ApiTimeoutError);
  globalThis.setTimeout = setTimeout;
});

test('preserves configuration errors from API methods', async () => {
  delete process.env.EXPO_PUBLIC_API_BASE_URL;
  await assert.rejects(api.getHealth(), ApiConfigurationError);
});

test.after(() => {
  if (originalBaseUrl === undefined) {
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
  } else {
    withBaseUrl(originalBaseUrl);
  }
  globalThis.fetch = originalFetch;
});
