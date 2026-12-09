import assert from 'node:assert/strict';
import test from 'node:test';

import { ApiError, ApiNetworkError } from '../../api/client.ts';
import { resolveSavedCafes } from './saved-cafes.ts';

const branch = {
  id: '11111111-1111-4111-8111-111111111111',
  cafe: { id: '22222222-2222-4222-8222-222222222222', name: 'Café One' },
  branchName: null,
  address: '1 Test Street',
  area: null,
  city: 'Chennai',
  latitude: null,
  longitude: null,
  ratingValue: null,
  reviewCount: null,
  priceLevel: null,
  costForTwoInr: null,
  parkingAvailable: null,
  openingHours: null,
  editorialSummary: null,
  featured: false,
  photos: [],
  tags: [],
};

test('keeps resolved and unresolved cafés visible alongside retryable failures', async () => {
  const resolution = await resolveSavedCafes(['published', 'unpublished', 'offline'], async (id) => {
    if (id === 'published') {
      return { data: { ...branch, id } };
    }
    if (id === 'unpublished') {
      throw new ApiError(404);
    }
    throw new ApiNetworkError();
  });

  assert.deepEqual(resolution.cafes.map((cafe) => cafe.id), ['published']);
  assert.deepEqual(resolution.unresolvedIds, ['unpublished']);
  assert.deepEqual(resolution.failedIds, ['offline']);
});
