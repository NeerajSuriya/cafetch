import assert from 'node:assert/strict';
import test from 'node:test';

import {
  countActiveDiscoverFilters,
  filterDiscoverCafes,
  getAvailableAreas,
  getAvailableEditorialTags,
  searchDiscoverCafes,
  getSearchSuggestions,
  sortDiscoverCafes,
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
  sortBy: 'popularity',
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

test('hides importer-generated source-locality suffixes from existing records', () => {
  assert.equal(
    getCafeDisplayName('KUP Coffee Roasters, Nungambakkam', 'KUP Coffee Roasters, Nungambakkam - Teynampet'),
    'KUP Coffee Roasters, Nungambakkam'
  );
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
    latitude: null,
    longitude: null,
    rating: null,
    reviewCount: null,
    priceLevel: null,
    parkingAvailable: null,
    openingHours: null,
    editorialSummary: null,
    featured: false,
    popularityScore: null,
    areaPopularityScore: null,
    primaryPhoto: null,
    tags: [],
  });
});

test('applies only rating, price, and parking filters supported by list data', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'rated', ratingValue: 4.5, priceLevel: 2, parkingAvailable: true }),
    toDiscoverCafe({ ...branch, id: 'unrated', ratingValue: null, priceLevel: null, parkingAvailable: null }),
  ];
  const activeFilters = { ...filters, minRating: 4, maxPriceLevel: 2, parkingOnly: true };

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

test('orders areas and popular cafés by backend popularity scores', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'area-low', area: 'Adyar', areaPopularityScore: 0.2, popularityScore: 0.2 }),
    toDiscoverCafe({ ...branch, id: 'area-high', area: 'Teynampet', areaPopularityScore: 0.9, popularityScore: 0.9 }),
    toDiscoverCafe({ ...branch, id: 'cafe-high', area: 'Adyar', areaPopularityScore: 0.2, popularityScore: 0.8 }),
  ];

  assert.deepEqual(getAvailableAreas(cafes), ['Teynampet', 'Adyar']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'popularity').map(({ id }) => id), ['area-high', 'cafe-high', 'area-low']);

  const tiedBranches = [
    toDiscoverCafe({ ...branch, id: 'branch-b', branchName: 'Alpha', popularityScore: 0.5, reviewCount: 10 }),
    toDiscoverCafe({ ...branch, id: 'branch-a', branchName: 'Zulu', popularityScore: 0.5, reviewCount: 10 }),
  ];
  assert.deepEqual(sortDiscoverCafes(tiedBranches, 'popularity').map(({ id }) => id), ['branch-a', 'branch-b']);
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

test('matches partial keywords and small typos across the full local catalogue', () => {
  const cafes = [toDiscoverCafe({ ...branch, cafe: { ...branch.cafe, name: 'Blue Tokai' }, area: 'Adyar' })];

  assert.deepEqual(searchDiscoverCafes(cafes, filters, 'tok').map(({ id }) => id), [branch.id]);
  assert.deepEqual(searchDiscoverCafes(cafes, filters, 'tokaii').map(({ id }) => id), [branch.id]);
  assert.deepEqual(searchDiscoverCafes(cafes, filters, 'adyar').map(({ id }) => id), [branch.id]);
});

test('combines rating, parking, distance, and opening-hours filters', () => {
  const cafes = [
    toDiscoverCafe({
      ...branch,
      id: 'near-open',
      latitude: 13.0827,
      longitude: 80.2707,
      ratingValue: 4.8,
      parkingAvailable: true,
      openingHours: { days: { monday: { periods: [{ opens: '09:00', closes: '18:00' }] } } },
    }),
    toDiscoverCafe({
      ...branch,
      id: 'far-closed',
      latitude: 13.2,
      longitude: 80.3,
      ratingValue: 4.9,
      parkingAvailable: true,
      openingHours: { days: { monday: { periods: [] } } },
    }),
  ];
  const activeFilters = { ...filters, minRating: 4.5, maxDistanceKm: 3, parkingOnly: true, openNow: true };
  const mondayMorning = new Date('2026-12-07T04:00:00.000Z');

  assert.deepEqual(filterDiscoverCafes(cafes, activeFilters, { latitude: 13.0827, longitude: 80.2707 }, mondayMorning).map(({ id }) => id), ['near-open']);
});

test('sorts nearest, rated, and budget results while keeping unknown metadata last', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'unknown', latitude: null, longitude: null, ratingValue: null, priceLevel: null }),
    toDiscoverCafe({ ...branch, id: 'two', latitude: 13.09, longitude: 80.27, ratingValue: 4.2, priceLevel: 2 }),
    toDiscoverCafe({ ...branch, id: 'one', latitude: 13.083, longitude: 80.27, ratingValue: 4.8, priceLevel: 1 }),
  ];
  const origin = { latitude: 13.0827, longitude: 80.2707 };

  assert.deepEqual(sortDiscoverCafes(cafes, 'nearest', origin).map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'highest-rated').map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'budget-low').map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'budget-high').map(({ id }) => id), ['two', 'one', 'unknown']);
});

test('prioritizes recent searches and returns matching suggestions', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, cafe: { ...branch.cafe, name: 'Blue Tokai' }, area: 'Adyar' }),
    toDiscoverCafe({ ...branch, id: 'two', cafe: { ...branch.cafe, name: 'Cafe Coffee Day' }, area: 'T Nagar' }),
  ];

  assert.deepEqual(getSearchSuggestions(cafes, '', ['T Nagar', 'Blue Tokai'], 2), ['T Nagar', 'Blue Tokai']);
  assert.deepEqual(getSearchSuggestions(cafes, 'tok', [], 2), ['Blue Tokai']);
});
