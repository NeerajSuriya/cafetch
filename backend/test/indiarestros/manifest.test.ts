import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPhotoFirstManifest,
  createPhotoFirstManifestEntry,
  reconcileExistingBranch,
  scorePhotoFirstCandidate,
  type ExistingBranchForReconciliation,
} from '../../src/indiarestros/manifest';
import { fixtureMinimalData, fixtureRestaurantDetail } from './fixtures';

const existingBranch: ExistingBranchForReconciliation = {
  branchId: '11111111-1111-4111-8111-111111111111',
  cafeId: '22222222-2222-4222-8222-222222222222',
  cafeName: 'Soroco House',
  branchName: 'Soroco House - Anna Nagar',
  address: fixtureRestaurantDetail.address.street,
  area: 'Anna Nagar',
  city: 'Chennai',
  latitude: fixtureRestaurantDetail.lat,
  longitude: fixtureRestaurantDetail.lon,
  catalogSourceName: 'legacy-catalog',
  catalogSourceLocationId: null,
};

test('photo-first candidate scoring rewards photos and catalogue signals', () => {
  const result = scorePhotoFirstCandidate(fixtureRestaurantDetail);

  assert.ok(result.score > 20);
  assert.ok(result.reasons.includes('2 photos'));
  assert.ok(result.reasons.includes('coffee'));
});

test('photo-first manifest rejects conflicting coordinate representations', () => {
  const conflicting = { ...fixtureRestaurantDetail, lat: fixtureRestaurantDetail.lat + 0.001 };
  const result = createPhotoFirstManifestEntry(conflicting);

  assert.equal('branch' in result, false);
  assert.deepEqual(result.reasons, ['IndiaRestros latitude/longitude and GeoJSON coordinates conflict']);
});

test('photo-first manifest rejects branches without photos', () => {
  const result = createPhotoFirstManifestEntry(fixtureMinimalData);

  assert.equal('branch' in result, false);
  assert.match(result.reasons.join('; '), /no photographs returned/);
});

test('reconciliation preserves an existing UUID on a strong identity and coordinate match', () => {
  const result = reconcileExistingBranch(fixtureRestaurantDetail, [existingBranch]);

  assert.deepEqual(result, {
    existingBranchId: existingBranch.branchId,
    existingCafeId: existingBranch.cafeId,
    method: 'identity-and-coordinate',
  });
});

test('manifest sorts photo candidates and keeps rejected entries separate', () => {
  const manifest = buildPhotoFirstManifest(
    [fixtureMinimalData, fixtureRestaurantDetail],
    [existingBranch],
    50
  );

  assert.equal(manifest.search.requested, 50);
  assert.equal(manifest.candidates.length, 1);
  assert.equal(manifest.rejected.length, 1);
  assert.equal(manifest.candidates[0]?.reconciliation.existingBranchId, existingBranch.branchId);
  assert.equal(manifest.candidates[0]?.photoReview, 'required');
  assert.deepEqual(manifest.candidates[0]?.sourceMetadata.cuisines, fixtureRestaurantDetail.cuisines);
  assert.equal(manifest.candidates[0]?.sourceMetadata.amenities[0], fixtureRestaurantDetail.amenities[0]);
});
