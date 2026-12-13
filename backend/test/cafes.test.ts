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

test('lists ranked published branches with a consistent pagination envelope', async () => {
  const { calls, database } = mockDatabase(() => [branch]);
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
          popularityScore: 0.96,
          areaPopularityScore: 0.99,
          primaryPhoto: { imageUrl: 'https://images.example/primary.jpg', thumbnailUrl: null },
          tags: [{ id: '55555555-5555-4555-8555-555555555555', slug: 'cozy', label: 'Cozy' }],
        },
      ],
      pagination: { page: 1, pageSize: 20, total: '1', totalPages: '1' },
    });
    assert.deepEqual(calls[0]?.values, []);
    assert.match(calls[0]?.text ?? '', /cafe_branches\.status = 'published'/);
    assert.doesNotMatch(calls[0]?.text ?? '', /canonical_neighbourhood/);
  } finally {
    await app.close();
  }
});

test('canonical neighbourhood display and filtering are opt-in and reversible', async () => {
  const { calls, database } = mockDatabase((text) =>
    text.includes('canonical_neighbourhood') ? [{ ...branch, area: 'T. Nagar' }] : [branch]
  );
  const app = buildApp({ database, logger: false, canonicalNeighbourhoodsEnabled: true });

  try {
    const response = await app.inject({ method: 'GET', url: '/v1/cafes?area=T.%20Nagar' });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().data[0]?.area, 'T. Nagar');
    assert.match(calls[0]?.text ?? '', /locality_verification_status IN \('manually_verified', 'proposed'\)/);
    assert.match(calls[0]?.text ?? '', /canonical_neighbourhood/);
    assert.match(calls[0]?.text ?? '', /ELSE NULL/);
  } finally {
    await app.close();
  }
});

test('paginates after ranking and filtering the full catalogue', async () => {
  const rows = Array.from({ length: 21 }, (_, index) => ({
    ...branch,
    id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
    cafe_name: `Café ${String(index + 1).padStart(2, '0')}`,
    review_count: index + 1,
  }));
  const { database } = mockDatabase(() => rows);
  const app = buildApp({ database, logger: false });

  try {
    const response = await app.inject({ method: 'GET', url: '/v1/cafes?page=2&pageSize=20' });

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.json().pagination, {
      page: 2,
      pageSize: 20,
      total: '21',
      totalPages: '2',
    });
    assert.equal(response.json().data.length, 1);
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
    assert.deepEqual(calls[0]?.values, [city]);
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

    assert.equal(calls.length, 0);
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
