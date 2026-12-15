import assert from 'node:assert/strict';
import test from 'node:test';

import { buildGoogleMapsDirectionsUrl, buildGoogleMapsPlaceUrl, getCafeBranchAddress } from './google-maps.ts';

const cafe = {
  name: 'Café One — Adyar',
  address: '1 Test Street',
  area: 'Adyar',
  city: 'Chennai',
  latitude: 13.001,
  longitude: 80.256,
};

test('builds a branch-specific Google Maps listing URL', () => {
  assert.equal(
    buildGoogleMapsPlaceUrl({ ...cafe, googlePlaceId: 'ChIJ-test' }),
    'https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20One%20%E2%80%94%20Adyar%2C%201%20Test%20Street%2C%20Adyar%2C%20Chennai&query_place_id=ChIJ-test'
  );
});

test('falls back to name and full branch address without a Place ID', () => {
  assert.equal(getCafeBranchAddress(cafe), '1 Test Street, Adyar, Chennai');
  assert.equal(
    buildGoogleMapsPlaceUrl({ ...cafe, googlePlaceId: null }),
    'https://www.google.com/maps/search/?api=1&query=Caf%C3%A9%20One%20%E2%80%94%20Adyar%2C%201%20Test%20Street%2C%20Adyar%2C%20Chennai'
  );
});

test('uses coordinates for directions and address when coordinates are unavailable', () => {
  assert.equal(
    buildGoogleMapsDirectionsUrl(cafe),
    'https://www.google.com/maps/dir/?api=1&destination=13.001%2C80.256'
  );
  assert.equal(
    buildGoogleMapsDirectionsUrl({ ...cafe, latitude: null, longitude: null }),
    'https://www.google.com/maps/dir/?api=1&destination=1%20Test%20Street%2C%20Adyar%2C%20Chennai'
  );
});
