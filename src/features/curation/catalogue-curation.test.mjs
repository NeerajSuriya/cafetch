import assert from 'node:assert/strict';
import test from 'node:test';

import {
  applyCatalogueCuration,
  getCatalogueCuration,
} from './catalogue-curation.ts';

const branch = {
  id: 'future-branch',
  cafe: { id: 'cafe', name: 'Blue Brew Cafe' },
  branchName: 'Adyar',
  address: '1 Test Street',
  area: 'Adyar',
  city: 'Chennai',
  latitude: 13.0,
  longitude: 80.2,
  ratingValue: 4.5,
  reviewCount: 10,
  priceLevel: 2,
  costForTwoInr: 500,
  parkingAvailable: null,
  openingHours: null,
  amenities: [],
  editorialSummary: null,
  featured: false,
  primaryPhoto: { imageUrl: 'https://example/one.jpg', thumbnailUrl: null },
  photos: [
    { imageUrl: 'https://example/one.jpg', thumbnailUrl: null },
    { imageUrl: 'https://example/two.jpg', thumbnailUrl: null },
  ],
  tags: [],
};

test('hides obvious future tea stalls without deleting their records', () => {
  const teaStall = { ...branch, id: 'future-tea', cafe: { id: 'tea', name: 'Tea Stall' }, photos: [] };
  const curation = getCatalogueCuration(teaStall);
  assert.equal(curation.action, 'hide_reversible');
  assert.equal(applyCatalogueCuration([teaStall], { hideFromDiscover: true }).length, 0);
  assert.equal(applyCatalogueCuration([teaStall]).length, 1);
});

test('keeps all original photos while selecting an existing proposed cover', () => {
  const currentCover = 'https://indiarestros.com/img/IRR-4SPW5S4ZQN/58f013461717-1200.webp';
  const proposedCover = 'https://indiarestros.com/img/IRR-4SPW5S4ZQN/df55a5c244dc-1200.webp';
  const reportBranch = {
    ...branch,
    id: '0bccd028-2ae4-433e-8264-1bced1d65075',
    primaryPhoto: { imageUrl: currentCover, thumbnailUrl: null },
    photos: [
      { imageUrl: currentCover, thumbnailUrl: null },
      { imageUrl: proposedCover, thumbnailUrl: null },
    ],
  };
  const curated = applyCatalogueCuration([reportBranch])[0];
  assert.deepEqual(curated?.photos, reportBranch.photos);
  assert.equal(curated?.primaryPhoto?.imageUrl, proposedCover);
});

test('supports instant rollback through the feature flag option', () => {
  const curated = applyCatalogueCuration([branch], { enabled: false });
  assert.equal(curated[0]?.curation, undefined);
  assert.deepEqual(curated[0]?.photos, branch.photos);
});
