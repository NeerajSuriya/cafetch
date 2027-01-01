import assert from 'node:assert/strict';
import test from 'node:test';

import type { Pool } from 'pg';

import { buildApp } from '../src/app';

type QueryCall = {
  text: string;
  values: readonly unknown[] | undefined;
};

const branch = {
  id: '11111111-1111-4111-8111-111111111111',
  cafe_id: '22222222-2222-4222-8222-222222222222',
  cafe_name: 'Cafetch Coffee',
  branch_name: 'Mylapore',
  address: '1 Example Street',
  area: 'Mylapore',
  city: 'Chennai',
  latitude: '13.033900',
  longitude: '80.261900',
  rating_value: '4.5',
  review_count: 100,
  price_level: 2,
  cost_for_two_inr: 500,
  parking_available: true,
  opening_hours: null,
  amenities: ['wifi'],
  editorial_summary: 'A calm café.',
  featured: true,
  primary_photo: { imageUrl: 'https://images.example/primary.jpg', thumbnailUrl: null },
  photos: [
    { imageUrl: 'https://images.example/primary.jpg', thumbnailUrl: null },
    { imageUrl: 'https://images.example/second.jpg', thumbnailUrl: 'https://images.example/second-thumb.jpg' },
  ],
  editorial_tags: [{ id: '55555555-5555-4555-8555-555555555555', slug: 'cozy', label: 'Cozy' }],
};

function mockDatabase(handler: (text: string, values?: readonly unknown[]) => unknown[]) {
  const calls: QueryCall[] = [];
  const database = {
    query: async (text: string, values?: readonly unknown[]) => {
      calls.push({ text, values });
      return { rows: handler(text, values) };
    },
  } as unknown as Pick<Pool, 'query'>;

  return { calls, database };
}

test('lists published branches with a consistent pagination envelope', async () => {
  const { calls, database } = mockDatabase(() => [{ total: '1', cafes: [branch] }]);
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({ method: 'GET', url: '/v1/cafes' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json(), {
      data: [
        {
          id: branch.id,
          cafe: { id: branch.cafe_id, name: branch.cafe_name },
          branchName: branch.branch_name,
          address: branch.address,
          area: branch.area,
          city: branch.city,
          latitude: 13.0339,
          longitude: 80.2619,
          ratingValue: 4.5,
          reviewCount: 100,
          priceLevel: 2,
          costForTwoInr: 500,
          parkingAvailable: true,
          openingHours: null,
          amenities: ['wifi'],
          editorialSummary: branch.editorial_summary,
          featured: true,
          primaryPhoto: { imageUrl: 'https://images.example/primary.jpg', thumbnailUrl: null },
          photos: [
            { imageUrl: 'https://images.example/primary.jpg', thumbnailUrl: null },
            { imageUrl: 'https://images.example/second.jpg', thumbnailUrl: 'https://images.example/second-thumb.jpg' },
          ],
          tags: [{ id: '55555555-5555-4555-8555-555555555555', slug: 'cozy', label: 'Cozy' }],
        },
      ],
      pagination: {
        page: 1,
        pageSize: 30,
        total: '1',
        totalPages: '1',
        hasPrevious: false,
        hasNext: false,
      },
    });
    assert.deepEqual(calls[0]?.values, [30, 0]);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.status = 'published'/);
  } finally {
    await app.close();
  }
});

test('serializes large PostgreSQL count values without narrowing them to integers', async () => {
  const { database } = mockDatabase(() => [{ total: '2147483648', cafes: [] }]);
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({ method: 'GET', url: '/v1/cafes?pageSize=20' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().pagination, {
      page: 1,
      pageSize: 20,
      total: '2147483648',
      totalPages: '107374183',
      hasPrevious: false,
      hasNext: true,
    });
  } finally {
    await app.close();
  }
});

test('parameterizes list filters and rejects unsafe pagination inputs', async () => {
  const { calls, database } = mockDatabase(() => [{ total: '0', cafes: [] }]);
  const app = buildApp({ database, logger: false });
  const city = "Chennai' OR 1=1 --";

  try {
    const response = await app.inject({
      method: 'GET',
      url: `/v1/cafes?city=${encodeURIComponent(city)}&area=Mylapore&minRating=4.5&priceLevel=2&parking=true&page=2&pageSize=10`,
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls[0]?.values, [city, 'Mylapore', 4.5, 2, true, 10, 10]);
    assert.doesNotMatch(calls[0]?.text ?? '', /Chennai' OR 1=1/);

    const oversized = await app.inject({ method: 'GET', url: '/v1/cafes?pageSize=101' });
    assert.equal(oversized.statusCode, 400);
    assert.deepEqual(oversized.json(), {
      error: { code: 'invalid_request', message: 'pageSize must not exceed 100.' },
    });
    const unsafeOffset = await app.inject({
      method: 'GET',
      url: '/v1/cafes?page=9007199254740991&pageSize=100',
    });
    assert.equal(unsafeOffset.statusCode, 400);
    assert.deepEqual(unsafeOffset.json(), {
      error: { code: 'invalid_request', message: 'page is too large for pageSize.' },
    });
    assert.equal(calls.length, 1);
  } finally {
    await app.close();
  }
});

test('applies global search, tag filters, sorting, and fixed default page size in SQL', async () => {
  const { calls, database } = mockDatabase(() => [{ total: '31', cafes: [] }]);
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/cafes?q=Anna%20Nagar&maxPriceLevel=2&tags=cozy,work-friendly&sortBy=highest-rated',
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls[0]?.values, ['%Anna Nagar%', 2, ['cozy', 'work-friendly'], 30, 0]);
    assert.match(calls[0]?.text ?? '', /ILIKE \$1/);
    assert.match(calls[0]?.text ?? '', /concat_ws\(' · ', cafes\.name, cafe_branches\.branch_name\) ILIKE \$1/);
    assert.match(calls[0]?.text ?? '', /HAVING count\(DISTINCT editorial_tags\.slug\) = 2/);
    assert.match(calls[0]?.text ?? '', /rating_value DESC NULLS LAST/);
    assert.deepEqual(response.json().pagination, {
      page: 1,
      pageSize: 30,
      total: '31',
      totalPages: '2',
      hasPrevious: false,
      hasNext: true,
    });
  } finally {
    await app.close();
  }
});

test('does not bind unused coordinates for recommended sorting', async () => {
  const { calls, database } = mockDatabase(() => [{ total: '0', cafes: [] }]);
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({
      method: 'GET',
      url: '/v1/cafes?city=Chennai&latitude=13.0827&longitude=80.2707&page=1&pageSize=30&sortBy=recommended',
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls[0]?.values, ['Chennai', 30, 0]);
    assert.doesNotMatch(calls[0]?.text ?? '', /radians\(cafe_branches\.latitude/);
  } finally {
    await app.close();
  }
});

test('bounds map queries and saved queries by branch ids before pagination', async () => {
  const { calls, database } = mockDatabase(() => [{ total: '2', cafes: [] }]);
  const app = buildApp({ database, logger: false });
  const firstId = '11111111-1111-4111-8111-111111111111';
  const secondId = '22222222-2222-4222-8222-222222222222';

  try {
    const response = await app.inject({
      method: 'GET',
      url: `/v1/cafes?ids=${firstId},${secondId}&minLatitude=12.9&maxLatitude=13.2&minLongitude=80.1&maxLongitude=80.4&pageSize=100`,
    });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(calls[0]?.values, [[firstId, secondId], 12.9, 13.2, 80.1, 80.4, 100, 0]);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.id = ANY\(\$1::uuid\[\]\)/);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.latitude BETWEEN \$2 AND \$3/);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.longitude BETWEEN \$4 AND \$5/);
    assert.match(calls[0]?.text ?? '', /md5\(id::text \|\| ':' \|\| to_char\(\(now\(\) AT TIME ZONE 'Asia\/Kolkata'\)/);
  } finally {
    await app.close();
  }
});

test('rejects incomplete or reversed map bounds before querying the database', async () => {
  const { calls, database } = mockDatabase(() => []);
  const app = buildApp({ database, logger: false });

  try {
    for (const url of [
      '/v1/cafes?minLatitude=12.9&maxLatitude=13.2',
      '/v1/cafes?minLatitude=13.2&maxLatitude=12.9&minLongitude=80.1&maxLongitude=80.4',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      assert.equal(response.statusCode, 400);
    }
    assert.equal(calls.length, 0);
  } finally {
    await app.close();
  }
});

test('rejects invalid page, rating, price, and parking filters before querying the database', async () => {
  const { calls, database } = mockDatabase(() => []);
  const app = buildApp({ database, logger: false });

  try {
    for (const url of [
      '/v1/cafes?page=0',
      '/v1/cafes?pageSize=0',
      '/v1/cafes?minRating=5.1',
      '/v1/cafes?priceLevel=5',
      '/v1/cafes?parking=yes',
    ]) {
      const response = await app.inject({ method: 'GET', url });
      assert.equal(response.statusCode, 400);
    }

    const invalidOpenNow = await app.inject({ method: 'GET', url: '/v1/cafes?openNow=maybe' });
    assert.equal(invalidOpenNow.statusCode, 400);
    assert.deepEqual(invalidOpenNow.json(), {
      error: { code: 'invalid_request', message: 'openNow must be true or false.' },
    });

    const anyHours = await app.inject({ method: 'GET', url: '/v1/cafes?openNow=false' });
    assert.equal(anyHours.statusCode, 200);
    assert.doesNotMatch(calls.at(-1)?.text ?? '', /jsonb_array_elements/);
    assert.equal(calls.length, 1);
  } finally {
    await app.close();
  }
});

test('returns 404 for unknown, unpublished, and invalid café branch ids', async () => {
  const { calls, database } = mockDatabase(() => []);
  const app = buildApp({ database, logger: false });

  try {
    const unknown = await app.inject({
      method: 'GET',
      url: '/v1/cafes/11111111-1111-4111-8111-111111111111',
    });
    const versionSeven = await app.inject({
      method: 'GET',
      url: '/v1/cafes/018f47b8-6f3d-7f15-8ec5-0242ac120002',
    });
    const invalid = await app.inject({ method: 'GET', url: '/v1/cafes/not-a-uuid' });

    assert.equal(unknown.statusCode, 404);
    assert.equal(versionSeven.statusCode, 404);
    assert.equal(invalid.statusCode, 404);
    assert.equal(calls.length, 2);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.status = 'published'/);
  } finally {
    await app.close();
  }
});

test('returns only approved usable photos and editorial tags for a published branch', async () => {
  const { calls, database } = mockDatabase((text) => {
    if (text.includes('SELECT id, image_url, thumbnail_url')) {
      return [
        {
          id: '33333333-3333-4333-8333-333333333333',
          image_url: 'https://images.example/photo.jpg',
          thumbnail_url: null,
          source_name: 'Licensed source',
          source_url: 'https://source.example/photo',
          attribution_text: 'Licensed source',
          attribution_url: null,
          license_text: 'CC BY 4.0',
          license_url: 'https://creativecommons.org/licenses/by/4.0/',
          position: 0,
          is_primary: true,
        },
      ];
    }

    if (text.includes('FROM cafe_branch_tags')) {
      return [{ id: '44444444-4444-4444-8444-444444444444', slug: 'work-friendly', label: 'Work friendly' }];
    }

    return [branch];
  });
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({ method: 'GET', url: `/v1/cafes/${branch.id}` });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.deepEqual(body.data.photos, [
      {
        id: '33333333-3333-4333-8333-333333333333',
        imageUrl: 'https://images.example/photo.jpg',
        thumbnailUrl: null,
        sourceName: 'Licensed source',
        sourceUrl: 'https://source.example/photo',
        attributionText: 'Licensed source',
        attributionUrl: null,
        licenseText: 'CC BY 4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        position: 0,
        isPrimary: true,
      },
    ]);
    assert.deepEqual(body.data.tags, [
      { id: '44444444-4444-4444-8444-444444444444', slug: 'work-friendly', label: 'Work friendly' },
    ]);

    const photoQuery = calls.find((call) => call.text.includes('FROM cafe_photos'))?.text ?? '';
    assert.match(photoQuery, /approval_status = 'approved'/);
    assert.match(photoQuery, /is_usable = TRUE/);
  } finally {
    await app.close();
  }
});

test('uses the injected database for health and hides database errors', async () => {
  const healthy = mockDatabase(() => []);
  const healthyApp = buildApp({ database: healthy.database, logger: false });

  try {
    const response = await healthyApp.inject({ method: 'GET', url: '/health/database' });
    assert.equal(response.statusCode, 200);
    assert.equal(healthy.calls[0]?.text, 'SELECT 1');
  } finally {
    await healthyApp.close();
  }

  const failing = mockDatabase(() => {
    throw new Error('SQL details must not reach the client');
  });
  const failingApp = buildApp({ database: failing.database, logger: false });

  try {
    const response = await failingApp.inject({ method: 'GET', url: '/v1/cafes' });
    assert.equal(response.statusCode, 500);
    assert.deepEqual(response.json(), {
      error: { code: 'internal_error', message: 'Internal server error.' },
    });
  } finally {
    await failingApp.close();
  }
});

test('allows browser reads for public API routes without exposing admin routes to CORS', async () => {
  const { database } = mockDatabase(() => []);
  const app = buildApp({ database, logger: false });

  try {
    const health = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'https://cafetch.example' } });
    assert.equal(health.headers['access-control-allow-origin'], '*');

    const admin = await app.inject({ method: 'GET', url: '/admin', headers: { origin: 'https://cafetch.example' } });
    assert.equal(admin.headers['access-control-allow-origin'], undefined);
  } finally {
    await app.close();
  }
});
