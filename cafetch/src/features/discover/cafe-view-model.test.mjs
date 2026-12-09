import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countActiveDiscoverFilters,
  filterDiscoverCafes,
  getAvailableAreas,
  getAvailableEditorialTags,
  searchDiscoverCafes,
  getCafeDisplayName,
  toDiscoverCafe,
} from './cafe-view-model.ts';

const filters = {
  minRating: null,
  maxPriceLevel: null,
  maxDistanceKm: null,
  aestheticTags: [],
  parkingOnly: false,
  openNow: false,
};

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
};

test('formats duplicate brand and branch names without repeating them', () => {
  assert.equal(getCafeDisplayName('Café One', 'Café One'), 'Café One');
  assert.equal(getCafeDisplayName('Café One', 'café one'), 'Café One');
  assert.equal(getCafeDisplayName('Café One', 'Mylapore'), 'Café One — Mylapore');
});

test('maps a backend branch without inventing nullable UI values', () => {
  assert.deepEqual(toDiscoverCafe(branch), {
    id: branch.id,
    name: 'Café One',
    cafeName: 'Café One',
    branchName: null,
    address: '1 Test Street',
    area: null,
    city: 'Chennai',
    rating: null,
    reviewCount: null,
    priceLevel: null,
    parkingAvailable: null,
    editorialSummary: null,
    featured: false,
    primaryPhoto: null,
    tags: [],
  });
});

test('applies only rating, price, and parking filters supported by list data', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'rated', ratingValue: 4.5, priceLevel: 2, parkingAvailable: true }),
    toDiscoverCafe({ ...branch, id: 'unrated', ratingValue: null, priceLevel: null, parkingAvailable: null }),
  ];
  const activeFilters = { ...filters, minRating: 4, maxPriceLevel: 2, parkingOnly: true, openNow: true };

  assert.deepEqual(filterDiscoverCafes(cafes, activeFilters).map((cafe) => cafe.id), ['rated']);
  assert.equal(countActiveDiscoverFilters(activeFilters), 3);
});

test('matches café name, branch name, area, address, and city locally', () => {
  const cafe = toDiscoverCafe({ ...branch, branchName: 'Beach Road', area: 'Adyar' });

  for (const query of ['café', 'beach', 'adyar', 'test street', 'chennai']) {
    assert.deepEqual(searchDiscoverCafes([cafe], filters, query).map((result) => result.id), [branch.id]);
  }
  assert.deepEqual(searchDiscoverCafes([cafe], filters, 'missing').map((result) => result.id), []);
});

test('derives areas and editorial tags without inventing catalogue data', () => {
  const cafes = [
    toDiscoverCafe({
      ...branch,
      id: 'one',
      area: 'Adyar',
      tags: [{ id: 'tag-1', slug: 'work-friendly', label: 'Work friendly' }],
    }),
    toDiscoverCafe({
      ...branch,
      id: 'two',
      area: 'Besant Nagar',
      tags: [{ id: 'tag-2', slug: 'cozy', label: 'Cozy' }],
    }),
    toDiscoverCafe({ ...branch, id: 'three', area: 'Adyar', tags: [] }),
  ];

  assert.deepEqual(getAvailableAreas(cafes), ['Adyar', 'Besant Nagar']);
  assert.deepEqual(getAvailableEditorialTags(cafes).map(({ slug }) => slug), ['cozy', 'work-friendly']);
});

test('filters cafés by selected editorial tag', () => {
  const cafes = [
    toDiscoverCafe({
      ...branch,
      id: 'tagged',
      tags: [{ id: 'tag-1', slug: 'cozy', label: 'Cozy' }],
    }),
    toDiscoverCafe({ ...branch, id: 'untagged', tags: [] }),
  ];
  const activeFilters = { ...filters, aestheticTags: ['cozy'] };

  assert.deepEqual(filterDiscoverCafes(cafes, activeFilters).map(({ id }) => id), ['tagged']);
  assert.equal(countActiveDiscoverFilters(activeFilters), 1);
});
