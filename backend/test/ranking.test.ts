import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesCafeFilters, rankCatalogue } from '../src/ranking';

function cafe(overrides = {}) {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    cafe_name: 'Test Café',
    area: 'Adyar',
    rating_value: 4.5,
    review_count: 100,
    price_level: 2,
    parking_available: true,
    ...overrides,
  };
}

test('calculates logarithmic review and Bayesian popularity components', () => {
  const [top, second] = rankCatalogue([
    cafe({ id: 'top', cafe_name: 'Doveton Cafe', review_count: 1000 }),
    cafe({ id: 'second', cafe_name: 'Double Roti', review_count: 100 }),
  ]);

  assert.ok(top && second);
  assert.equal(top.popularity_score, 0.96);
  assert.ok(Math.abs(second.popularity_score - (0.6 * (Math.log1p(100) / Math.log1p(1000)) + 0.36)) < 1e-12);
});

test('treats missing review counts as zero and missing ratings as zero score', () => {
  const ranked = rankCatalogue([
    cafe({ id: 'known-rating', rating_value: 5, review_count: null }),
    cafe({ id: 'missing-rating', rating_value: null, review_count: 100 }),
  ]);

  const knownRating = ranked.find(({ id }) => id === 'known-rating');
  const missingRating = ranked.find(({ id }) => id === 'missing-rating');
  assert.ok(knownRating && missingRating);
  assert.equal(knownRating.review_count, null);
  assert.equal(knownRating.popularity_score, 0.4);
  assert.equal(missingRating.popularity_score, 0.6);
});

test('uses deterministic review, name, and branch id tie-breakers', () => {
  const ranked = rankCatalogue([
    cafe({ id: 'b', cafe_name: 'Same Café', review_count: 10 }),
    cafe({ id: 'a', cafe_name: 'Same Café', review_count: 10 }),
    cafe({ id: 'c', cafe_name: 'Another Café', review_count: 10 }),
  ]);

  assert.deepEqual(ranked.map(({ id }) => id), ['c', 'a', 'b']);
});

test('aggregates area popularity and applies the score to every branch in the area', () => {
  const ranked = rankCatalogue([
    cafe({ id: 'adyar-one', area: 'Adyar', review_count: 1000 }),
    cafe({ id: 'adyar-two', area: 'Adyar', review_count: 1 }),
    cafe({ id: 'anna-one', area: 'Anna Nagar', review_count: 100 }),
  ]);

  const adyarScores = ranked.filter(({ area }) => area === 'Adyar').map(({ area_popularity_score }) => area_popularity_score);
  assert.equal(new Set(adyarScores).size, 1);
  assert.ok((adyarScores[0] ?? 0) > (ranked.find(({ area }) => area === 'Anna Nagar')?.area_popularity_score ?? 1));
});

test('handles empty catalogues and list filters safely', () => {
  assert.deepEqual(rankCatalogue([]), []);
  assert.equal(matchesCafeFilters(cafe(), { area: 'Adyar', minRating: 4, priceLevel: 2, parking: true }), true);
  assert.equal(matchesCafeFilters(cafe(), { area: 'Anna Nagar' }), false);
  assert.equal(matchesCafeFilters(cafe({ rating_value: null }), { minRating: 4 }), false);
});
