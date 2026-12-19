import test from 'node:test';
import assert from 'node:assert/strict';

import { createPrivateImportPlan } from '../../src/indiarestros/batch-importer';
import { mapPhotos, mapRestaurantToBranch } from '../../src/indiarestros/mapper';
import type { PhotoFirstManifest, PhotoFirstManifestEntry } from '../../src/indiarestros/manifest';
import { fixtureRestaurantDetail } from './fixtures';

function candidate(sourceId: string, overrides: Partial<PhotoFirstManifestEntry> = {}): PhotoFirstManifestEntry {
  const branch = mapRestaurantToBranch({ ...fixtureRestaurantDetail, id: sourceId });
  return {
    sourceId,
    branch,
    sourceMetadata: {
      cuisines: fixtureRestaurantDetail.cuisines,
      amenities: fixtureRestaurantDetail.amenities,
      phones: [],
      website: null,
      service: fixtureRestaurantDetail.service,
      ratings: [],
      costForTwo: null,
      priceBand: fixtureRestaurantDetail.price_band,
      hoursRaw: null,
      sourceRecords: fixtureRestaurantDetail.sources,
      updated: fixtureRestaurantDetail.updated,
    },
    photos: mapPhotos(fixtureRestaurantDetail),
    priorityScore: 1,
    priorityReasons: [],
    reconciliation: { existingBranchId: null, existingCafeId: null, method: null },
    decision: 'eligible-for-review',
    photoReview: 'passed',
    usagePermission: 'unverified',
    ...overrides,
  };
}

function manifest(candidates: PhotoFirstManifestEntry[]): PhotoFirstManifest {
  return {
    generatedAt: '2026-12-19T00:00:00.000Z',
    search: { city: 'chennai', kind: 'cafe', requested: candidates.length, returned: candidates.length },
    deduplicatedCount: candidates.length,
    duplicateCount: 0,
    existingMatchCount: 0,
    eligibleNewCount: candidates.length,
    photoReviewRequired: 0,
    editorialReviewRequired: candidates.length,
    usagePermissionReviewRequired: candidates.length,
    estimatedApiRequests: 0,
    photoUrlsChecked: candidates.reduce((count, item) => count + item.photos.length, 0),
    photosAccepted: candidates.reduce((count, item) => count + item.photos.length, 0),
    photosRejected: 0,
    candidates,
    rejected: [],
  };
}

test('private import planning keeps every validated photo and creates 50-sized batches', () => {
  const entries = Array.from({ length: 51 }, (_, index) => candidate(`IRR-PLAN-${index}`));
  const plan = createPrivateImportPlan(manifest(entries));

  assert.equal(plan.candidateCount, 51);
  assert.equal(plan.photoCount, 102);
  assert.deepEqual(plan.batches.map((batch) => batch.sourceIds.length), [50, 1]);
  assert.equal(plan.batches[0]?.entries[0]?.photos.length, 2);
});

test('private import planning flags only ambiguous records and skips known existing branches', () => {
  const existing = candidate('IRR-EXISTING', {
    reconciliation: { existingBranchId: 'branch-1', existingCafeId: 'cafe-1', method: 'source-id' },
  });
  const ambiguous = candidate('IRR-BAD', {
    branch: { ...candidate('IRR-BAD').branch, latitude: 20 },
  });

  const plan = createPrivateImportPlan(manifest([existing, ambiguous]));

  assert.equal(plan.candidateCount, 0);
  assert.equal(plan.skippedExistingCount, 1);
  assert.deepEqual(plan.ambiguous.map((entry) => entry.sourceId), ['IRR-BAD']);
  assert.match(plan.ambiguous[0]?.reasons.join('; ') ?? '', /coordinates/);
});
