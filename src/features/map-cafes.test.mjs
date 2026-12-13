import assert from 'node:assert/strict';
import test from 'node:test';

import { mapCafeName, toMappableCafes } from './map-cafes.ts';

const cafe = (latitude, longitude, branchName = null) => ({
  id: `${latitude}:${longitude}`,
  cafe: { id: 'cafe-id', name: 'Cafe Test' },
  branchName,
  address: 'Address',
  area: null,
  city: 'Chennai',
  latitude,
  longitude,
  ratingValue: null,
  reviewCount: null,
  priceLevel: null,
  costForTwoInr: null,
  parkingAvailable: null,
  openingHours: null,
  editorialSummary: null,
  featured: false,
});

test('keeps only finite coordinates inside latitude and longitude bounds', () => {
  assert.deepEqual(
    toMappableCafes([
      cafe(13.0827, 80.2707),
      cafe(null, 80.2707),
      cafe(91, 80.2707),
      cafe(13.0827, Infinity),
    ]).map(({ id }) => id),
    ['13.0827:80.2707']
  );
});

test('uses the café and branch names for markers', () => {
  assert.equal(mapCafeName(cafe(13.0827, 80.2707, 'Adyar')), 'Cafe Test · Adyar');
  assert.equal(mapCafeName(cafe(13.0827, 80.2707, 'Cafe Test - Teynampet')), 'Cafe Test');
  assert.equal(mapCafeName(cafe(13.0827, 80.2707)), 'Cafe Test');
});
