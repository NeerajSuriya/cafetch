import test from 'node:test';
import assert from 'node:assert/strict';
import { dryRunImport, runImport } from '../../src/indiarestros/importer';
import type { ImportDatabasePool } from '../../src/indiarestros/importer';
import { mapRestaurantToBranch } from '../../src/indiarestros/mapper';
import { createMockClient } from './fixtures';
import { fixtureListResponse, fixtureRestaurantDetail, fixtureOvernightHours, fixtureNoHours, fixtureMinimalData } from './fixtures';

function createImportPool() {
  const state = {
    cafeId: null as string | null,
    branchId: null as string | null,
    photos: new Map<string, string>(),
    photoStates: [] as Array<{ approvalStatus: unknown; isUsable: unknown; isPrimary: unknown }>,
    branchCoordinates: null as {
      latitude: unknown;
      longitude: unknown;
      source: unknown;
      verifiedAt: unknown;
    } | null,
    writeQueries: 0,
    branchUpdateQueries: [] as string[],
  };

  return {
    state,
    pool: {
      async connect() {
        return {
          async query<T extends Record<string, unknown> = Record<string, unknown>>(
            text: string,
            values: unknown[] = []
          ): Promise<{ rows: T[] }> {
            if (text.includes('information_schema.columns')) return { rows: [{ count: '10' }] as T[] };
            if (text.includes("to_regclass('public.schema_migrations')")) return { rows: [{ table_name: 'schema_migrations' }] as T[] };
            if (text.includes('SELECT name FROM schema_migrations')) return { rows: [{ name: '005_neighbourhood_resolution.sql' }] as T[] };
            if (text === 'BEGIN' || text === 'COMMIT' || text === 'ROLLBACK') return { rows: [] };
            if (text.includes('SELECT id FROM cafes WHERE id IN')) {
              return { rows: state.cafeId ? [{ id: state.cafeId }] as T[] : [] };
            }
            if (text.includes('INSERT INTO cafes')) {
              state.cafeId = String(values[0]);
              state.writeQueries++;
              return { rows: [] };
            }
            if (text.includes('SELECT id FROM cafe_branches')) {
              return { rows: state.branchId ? [{ id: state.branchId }] as T[] : [] };
            }
            if (text.includes('INSERT INTO cafe_branches')) {
              const placeholders = [...text.matchAll(/\$(\d+)/g)].map((match) => Number(match[1]));
              assert.equal(Math.max(...placeholders), values.length);
              state.branchId = String(values[0]);
              state.branchCoordinates = {
                latitude: values[6],
                longitude: values[7],
                source: values[8],
                verifiedAt: values[9],
              };
              state.writeQueries++;
              return { rows: [] };
            }
            if (text.includes('UPDATE cafe_branches')) {
              state.branchUpdateQueries.push(text);
              state.writeQueries++;
              return { rows: [] };
            }
            if (text.includes('SELECT id, cafe_branch_id FROM cafe_photos')) {
              const sourcePhotoId = String(values[1]);
              const id = state.photos.get(sourcePhotoId);
              return { rows: id && state.branchId ? [{ id, cafe_branch_id: state.branchId }] as T[] : [] };
            }
            if (text.includes('INSERT INTO cafe_photos')) {
              state.photos.set(String(values[5]), String(values[0]));
              state.photoStates.push({ approvalStatus: values[11], isUsable: values[12], isPrimary: values[16] });
              state.writeQueries++;
              return { rows: [] };
            }
            if (text.includes('UPDATE cafe_photos')) {
              state.writeQueries++;
              return { rows: [] };
            }
            throw new Error(`Unexpected importer query: ${text}`);
          },
          release() {},
        };
      },
    } satisfies ImportDatabasePool,
  };
}

test('dryRunImport processes branches without database', async () => {
  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', fixtureListResponse],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 5,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.dryRun, true);
  assert.equal(result.branchesProcessed, 1);
  assert.equal(result.branchesCreated, 1);
  assert.equal(result.branchesUpdated, 0);
  assert.equal(result.branchesSkipped, 0);
  assert.equal(result.photosProcessed, 2);
  assert.equal(result.errors.length, 0);
  assert.ok(result.sampleBranch !== null);
  assert.equal(result.sampleBranch?.cafe_name, 'Soroco House');
  assert.equal(result.samplePhotos.length, 2);
});

test('dryRunImport handles multiple pages', async () => {
  const page1 = { ...fixtureListResponse, results: [fixtureListResponse.results[0]], next_offset: 1 };
  const page2 = { ...fixtureListResponse, results: [fixtureListResponse.results[0]], next_offset: undefined };

  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', page1],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":1}', page2],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', fixtureListResponse],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 2,
    batchSize: 1,
    log: () => {},
  });

  assert.equal(result.branchesProcessed, 2);
  assert.equal(result.branchesCreated, 2);
});

test('dryRunImport handles overnight hours correctly', async () => {
  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
    ['detail:IRR-TEST123456', fixtureOvernightHours],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.ok(result.sampleBranch !== null);
  const hours = result.sampleBranch!.opening_hours as { days: Record<string, { periods: { closesNextDay: boolean }[] }> };
  const mondayPeriod = hours.days.monday.periods[0];
  assert.equal(mondayPeriod.closesNextDay, true);
});

test('dryRunImport handles missing hours', async () => {
  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
    ['detail:IRR-TEST123456', fixtureNoHours],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.sampleBranch?.opening_hours, null);
});

test('dryRunImport handles minimal data with NULL values', async () => {
  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
    ['detail:IRR-TEST123456', fixtureMinimalData],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', { ...fixtureListResponse, results: [fixtureListResponse.results[0]] }],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.sampleBranch?.rating_value, null);
  assert.equal(result.sampleBranch?.review_count, null);
  assert.equal(result.sampleBranch?.price_level, null);
  assert.equal(result.sampleBranch?.cost_for_two_inr, null);
  assert.equal(result.sampleBranch?.opening_hours, null);
});

test('dryRunImport collects errors for failed branches', async () => {
  const failingClient = {
    async searchRestaurants() {
      return fixtureListResponse;
    },
    async getRestaurant() {
      throw new Error('Network error');
    },
    async listPlaces() {
      return { results: [] };
    },
  };

  const result = await dryRunImport({
    client: failingClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /Network error/);
});

test('dryRunImport respects maxBranches limit', async () => {
  const manyResults = {
    ...fixtureListResponse,
    results: Array.from({ length: 10 }, (_, i) => ({
      ...fixtureListResponse.results[0],
      id: `IRR-TEST${i}`,
      name: `Cafe ${i}`,
    })),
    count: 10,
    next_offset: 10,
  };

  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":3,"offset":0}', manyResults],
    ['detail:IRR-TEST0', fixtureRestaurantDetail],
    ['detail:IRR-TEST1', fixtureRestaurantDetail],
    ['detail:IRR-TEST2', fixtureRestaurantDetail],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', manyResults],
  ]));

  const result = await dryRunImport({
    client: mockClient,
    maxBranches: 3,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.branchesProcessed, 3);
});

test('unauthorized live imports stop before fetching or connecting to Neon', async () => {
  let searchCalls = 0;
  let connectCalls = 0;
  const client = {
    ...createMockClient(new Map()),
    async searchRestaurants() {
      searchCalls++;
      throw new Error('network access must be blocked');
    },
  };
  const pool = {
    async connect() {
      connectCalls++;
      throw new Error('database access must be blocked');
    },
  };

  const result = await runImport({
    client,
    pool,
    licenseApproved: false,
    maxBranches: 1,
    dryRun: false,
    log: () => {},
  });

  assert.equal(result.branchesProcessed, 0);
  assert.equal(result.branchesCreated, 0);
  assert.equal(result.photosProcessed, 0);
  assert.equal(searchCalls, 0);
  assert.equal(connectCalls, 0);
  assert.match(result.errors[0] ?? '', /licensing approval is required/);
});

test('personal-development imports require explicit coordinate and photo approvals', async () => {
  const { pool, state } = createImportPool();
  const client = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
  ]));

  const result = await runImport({
    client,
    pool,
    policy: 'personal-development',
    sourceLocationIds: new Set(['IRR-TEST123456']),
    approvedPhotoSelections: new Map([['IRR-TEST123456', 'abc123-1200.webp']]),
    coordinateVerifications: new Map([[
      'IRR-TEST123456',
      {
        latitude: 13.05,
        longitude: 80.24,
        source: 'test-venue-verifier',
        verifiedAt: '2026-12-06T00:00:00Z',
        scope: 'venue',
      },
    ]]),
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.errors.length, 0);
  assert.equal(result.branchesCreated, 1);
  assert.equal(result.branchesSkipped, 0);
  assert.equal(state.writeQueries > 0, true);
});

test('personal-development imports allow IndiaRestros coordinates without verification', async () => {
  const { pool, state } = createImportPool();
  const client = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
  ]));

  const result = await runImport({
    client,
    pool,
    policy: 'personal-development',
    sourceLocationIds: new Set(['IRR-TEST123456']),
    approvedPhotoSelections: new Map([['IRR-TEST123456', 'abc123-1200.webp']]),
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result.branchesCreated, 1);
  assert.equal(result.branchesSkipped, 0);
  assert.deepEqual(state.branchCoordinates, {
    latitude: 13.083173,
    longitude: 80.20887,
    source: 'indiarestros',
    verifiedAt: null,
  });
});

test('development personal imports auto-approve photos without a selection', async () => {
  const previousNodeEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';

  try {
    const { pool, state } = createImportPool();
    const client = createMockClient(new Map([
      ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
      ['detail:IRR-TEST123456', fixtureRestaurantDetail],
    ]));

    const result = await runImport({
      client,
      pool,
      policy: 'personal-development',
      sourceLocationIds: new Set(['IRR-TEST123456']),
      maxBranches: 1,
      batchSize: 5,
      log: () => {},
    });

    assert.equal(result.branchesCreated, 1);
    assert.equal(result.branchesSkipped, 0);
    assert.deepEqual(state.photoStates, [
      { approvalStatus: 'approved', isUsable: true, isPrimary: false },
      { approvalStatus: 'approved', isUsable: true, isPrimary: false },
    ]);
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
  }
});

test('production personal imports still require a reviewed photo selection', async () => {
  const previousNodeEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  try {
    const { pool } = createImportPool();
    const client = createMockClient(new Map([
      ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
      ['detail:IRR-TEST123456', fixtureRestaurantDetail],
    ]));

    const result = await runImport({
      client,
      pool,
      policy: 'personal-development',
      sourceLocationIds: new Set(['IRR-TEST123456']),
      maxBranches: 1,
      batchSize: 5,
      log: () => {},
    });

    assert.equal(result.branchesCreated, 0);
    assert.equal(result.branchesSkipped, 1);
    assert.match(result.rejectedBranches[0]?.reasons[0] ?? '', /photo selection/);
  } finally {
    if (previousNodeEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnvironment;
  }
});

test('repeated dry-run imports produce consistent mapped data (UUID preservation)', async () => {
  const mockClient = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
    ['{"city":"chennai","kind":"cafe","limit":1,"offset":0}', fixtureListResponse],
  ]));

  const result1 = await dryRunImport({
    client: mockClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  const result2 = await dryRunImport({
    client: mockClient,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  });

  assert.equal(result1.sampleBranch?.catalog_source_location_id, result2.sampleBranch?.catalog_source_location_id);
  assert.equal(result1.sampleBranch?.cafe_name, result2.sampleBranch?.cafe_name);
  assert.equal(result1.sampleBranch?.branch_name, result2.sampleBranch?.branch_name);
  assert.equal(result1.sampleBranch?.latitude, result2.sampleBranch?.latitude);
  assert.equal(result1.sampleBranch?.longitude, result2.sampleBranch?.longitude);
  assert.equal(result1.samplePhotos.length, result2.samplePhotos.length);
  assert.equal(result1.samplePhotos[0]?.source_photo_id, result2.samplePhotos[0]?.source_photo_id);
});

test('mapper does not infer coordinate provider from unrelated sources', () => {
  const branch1 = mapRestaurantToBranch(fixtureRestaurantDetail);
  const branch2 = mapRestaurantToBranch(fixtureRestaurantDetail);

  assert.equal(branch1.coordinate_source, branch2.coordinate_source);
  assert.equal(branch1.coordinate_source, 'indiarestros');
});

test('mapper produces deterministic coordinates_verified_at (always null)', () => {
  const branch1 = mapRestaurantToBranch(fixtureRestaurantDetail);
  const branch2 = mapRestaurantToBranch(fixtureMinimalData);

  assert.equal(branch1.coordinates_verified_at, null);
  assert.equal(branch2.coordinates_verified_at, null);
});

test('live imports stop before source fetches or writes when migration 005 is missing', async () => {
  let sourceCalls = 0;
  let databaseQueries = 0;
  const result = await runImport({
    client: {
      async searchRestaurants() {
        sourceCalls++;
        return fixtureListResponse;
      },
      async getRestaurant() {
        sourceCalls++;
        return fixtureRestaurantDetail;
      },
      async listPlaces() {
        return { results: [] };
      },
    },
    pool: {
      async connect() {
        return {
          async query<T extends Record<string, unknown> = Record<string, unknown>>(text: string): Promise<{ rows: T[] }> {
            databaseQueries++;
            if (text.includes('information_schema.columns')) return { rows: [{ count: '0' }] as T[] };
            throw new Error(`Unexpected query after migration gate: ${text}`);
          },
          release() {},
        };
      },
    },
    policy: 'personal-development',
    maxBranches: 1,
    log: () => {},
  });

  assert.equal(result.branchesProcessed, 0);
  assert.equal(sourceCalls, 0);
  assert.equal(databaseQueries, 1);
  assert.match(result.errors[0] ?? '', /005_neighbourhood_resolution\.sql is not applied/);
});

test('approved repeated imports preserve branch and photo UUIDs without duplicates', async () => {
  const { pool, state } = createImportPool();
  const client = createMockClient(new Map([
    ['{"city":"chennai","kind":"cafe","limit":5,"offset":0}', fixtureListResponse],
    ['detail:IRR-TEST123456', fixtureRestaurantDetail],
  ]));
  const options = {
    client,
    pool,
    licenseApproved: true,
    maxBranches: 1,
    batchSize: 5,
    log: () => {},
  };

  const first = await runImport(options);
  const branchId = state.branchId;
  const photoIds = [...state.photos.values()];
  const writesAfterFirstImport = state.writeQueries;
  const second = await runImport(options);

  assert.equal(first.branchesCreated, 1);
  assert.equal(first.photosProcessed, 2);
  assert.equal(second.branchesCreated, 0);
  assert.equal(second.branchesUpdated, 1);
  assert.equal(second.photosProcessed, 2);
  assert.equal(state.branchId, branchId);
  assert.deepEqual([...state.photos.values()], photoIds);
  assert.equal(state.photos.size, 2);
  assert.ok(state.writeQueries > writesAfterFirstImport);
  const protectedUpdate = state.branchUpdateQueries.find((query) => query.includes('locality_verification_status')) ?? '';
  assert.match(protectedUpdate, /WHEN locality_verification_status = 'manually_verified'/);
  assert.doesNotMatch(protectedUpdate, /canonical_neighbourhood\s*=/);
});