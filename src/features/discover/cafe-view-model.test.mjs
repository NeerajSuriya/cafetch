import assert from 'node:assert/strict';
import test from 'node:test';

import { orderRecommendedCafes, shuffleCafes } from './recommended-order.ts';
import { applyCatalogueCuration } from '../curation/catalogue-curation.ts';
import {
  countActiveDiscoverFilters,
  filterDiscoverCafes,
  getAvailableAreas,
  getAvailableEditorialTags,
  getPopularAreas,
  searchDiscoverCafes,
  getSearchSuggestions,
  sortDiscoverCafes,
  getCafeDisplayName,
  paginateDiscoverCafes,
  toDiscoverCafe,
} from './cafe-view-model.ts';

const filters = {
  minRating: null,
  maxPriceLevel: null,
  maxDistanceKm: null,
  aestheticTags: [],
  parkingOnly: false,
  openNow: false,
  sortBy: 'recommended',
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
    latitude: null,
    longitude: null,
    rating: null,
    reviewCount: null,
    priceLevel: null,
    parkingAvailable: null,
    openingHours: null,
    editorialSummary: null,
    featured: false,
    primaryPhoto: null,
    photos: [],
    tags: [],
  });
});

test('keeps cached catalogue photo fields array-compatible', () => {
  assert.deepEqual(toDiscoverCafe({ ...branch, photos: { stale: true } }).photos, []);
});

test('paginates after curation so hidden entries do not consume a page slot', () => {
  const cafes = [
    { ...branch, id: 'hidden', cafe: { ...branch.cafe, name: 'Tea Stall' }, amenities: [], photos: [], primaryPhoto: null },
    { ...branch, id: 'kept-one', amenities: [], photos: [], primaryPhoto: null },
    { ...branch, id: 'kept-two', amenities: [], photos: [], primaryPhoto: null },
  ];

  const curated = applyCatalogueCuration(cafes, { hideFromDiscover: true }).map(toDiscoverCafe);
  const page = paginateDiscoverCafes(curated, 1, 2);
  assert.deepEqual(page.data.map(({ id }) => id), ['kept-one', 'kept-two']);
  assert.equal(page.pagination.total, '2');
  assert.equal(page.pagination.totalPages, '1');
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

test('ranks areas by total reviews while preserving locality labels', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'one', area: 'T. Nagar', reviewCount: 20 }),
    toDiscoverCafe({ ...branch, id: 'two', area: 'T. Nagar', reviewCount: 15 }),
    toDiscoverCafe({ ...branch, id: 'three', area: 'Adyar', reviewCount: 25 }),
    toDiscoverCafe({ ...branch, id: 'four', area: 'Besant Nagar', reviewCount: null }),
  ];

  assert.deepEqual(getPopularAreas(cafes), ['T. Nagar', 'Adyar', 'Besant Nagar']);
  assert.deepEqual(getPopularAreas(cafes, 2), ['T. Nagar', 'Adyar']);

  const sevenAreas = Array.from({ length: 7 }, (_, index) =>
    toDiscoverCafe({ ...branch, id: `area-${index}`, area: `Area ${index}`, reviewCount: index + 1 })
  );
  assert.deepEqual(getPopularAreas(sevenAreas), ['Area 6', 'Area 5', 'Area 4', 'Area 3', 'Area 2', 'Area 1']);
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

test('shuffles a recommended order without changing its catalogue', () => {
  const cafes = ['one', 'two', 'three'];
  const shuffled = shuffleCafes(cafes, () => 0);

  assert.deepEqual(shuffled, ['two', 'three', 'one']);
  assert.deepEqual(cafes, ['one', 'two', 'three']);
});

test('prioritizes and bands recommended cafés around the current location', () => {
  const cafes = [
    { id: 'near-a', latitude: 13.09, longitude: 80.27 },
    { id: 'near-b', latitude: 13.1, longitude: 80.27 },
    { id: 'six-km', latitude: 13.135, longitude: 80.27 },
    { id: 'eleven-km', latitude: 13.18, longitude: 80.27 },
    { id: 'unknown', latitude: null, longitude: null },
  ];
  const origin = { latitude: 13.0827, longitude: 80.2707 };

  assert.deepEqual(
    orderRecommendedCafes(cafes, origin, () => 0).map(({ id }) => id),
    ['near-b', 'near-a', 'six-km', 'eleven-km', 'unknown']
  );
  assert.deepEqual(
    orderRecommendedCafes(cafes, null, () => 0).map(({ id }) => id),
    shuffleCafes(cafes, () => 0).map(({ id }) => id)
  );
});

test('sorts nearest, rated, and budget results while keeping unknown metadata last', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'unknown', latitude: null, longitude: null, ratingValue: null, priceLevel: null }),
    toDiscoverCafe({ ...branch, id: 'two', latitude: 13.09, longitude: 80.27, ratingValue: 4.2, priceLevel: 2 }),
    toDiscoverCafe({ ...branch, id: 'one', latitude: 13.083, longitude: 80.27, ratingValue: 4.8, priceLevel: 1 }),
  ];
  const origin = { latitude: 13.0827, longitude: 80.2707 };

  assert.deepEqual(sortDiscoverCafes(cafes, 'recommended').map(({ id }) => id), ['unknown', 'two', 'one']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'nearest', origin).map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'highest-rated').map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'budget-low').map(({ id }) => id), ['one', 'two', 'unknown']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'budget-high').map(({ id }) => id), ['two', 'one', 'unknown']);
});

test('uses curation scores only for recommended sorting', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, id: 'lower', ratingValue: 5, curation: { action: 'retain_lower', rankScore: 1, coverImageUrl: null } }),
    toDiscoverCafe({ ...branch, id: 'higher', ratingValue: 3, curation: { action: 'prioritize', rankScore: 4, coverImageUrl: null } }),
  ];

  assert.deepEqual(sortDiscoverCafes(cafes, 'recommended').map(({ id }) => id), ['higher', 'lower']);
  assert.deepEqual(sortDiscoverCafes(cafes, 'highest-rated').map(({ id }) => id), ['lower', 'higher']);
});

test('prioritizes recent searches and returns matching suggestions', () => {
  const cafes = [
    toDiscoverCafe({ ...branch, cafe: { ...branch.cafe, name: 'Blue Tokai' }, area: 'Adyar' }),
    toDiscoverCafe({ ...branch, id: 'two', cafe: { ...branch.cafe, name: 'Cafe Coffee Day' }, area: 'T Nagar' }),
  ];

  assert.deepEqual(getSearchSuggestions(cafes, '', ['T Nagar', 'Blue Tokai'], 2), ['T Nagar', 'Blue Tokai']);
  assert.deepEqual(getSearchSuggestions(cafes, 'tok', [], 2), ['Blue Tokai']);
});
