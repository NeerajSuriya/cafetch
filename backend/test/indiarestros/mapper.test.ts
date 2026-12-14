import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hasConsistentCoordinateRepresentations,
  mapRestaurantToBranch,
  mapRestaurantHitToBranch,
  mapPhotos,
  parseHours,
  pickBestRating,
  extractBranchName,
} from '../../src/indiarestros/mapper';
import {
  fixtureRestaurantDetail,
  fixtureRestaurantHit,
  fixtureOvernightHours,
  fixtureNoHours,
  fixtureMinimalData,
} from './fixtures';

test('pickBestRating returns highest count rating', () => {
  const ratings = [
    { src: 'google', value: 4.0, count: 100 },
    { src: 'zomato', value: 4.5, count: 500 },
    { src: 'magicpin', value: 4.2, count: 50 },
  ];
  const result = pickBestRating(ratings);
  assert.deepEqual(result, { src: 'zomato', value: 4.5, count: 500 });
});

test('pickBestRating returns null for empty array', () => {
  assert.equal(pickBestRating([]), null);
  assert.equal(pickBestRating(undefined), null);
});

test('pickBestRating handles zero counts', () => {
  const ratings = [
    { src: 'google', value: 4.0, count: 0 },
    { src: 'zomato', value: 4.5, count: 0 },
  ];
  const result = pickBestRating(ratings);
  assert.deepEqual(result, { src: 'google', value: 4.0, count: 0 });
});

test('extractBranchName returns branch name with locality', () => {
  assert.equal(extractBranchName('Soroco House', 'Anna Nagar'), 'Soroco House - Anna Nagar');
  assert.equal(extractBranchName('KUP Coffee Roasters', 'Teynampet'), 'KUP Coffee Roasters - Teynampet');
  assert.equal(extractBranchName('Test Cafe', undefined), null);
});

test('parseHours converts standard hours to structured format', () => {
  const raw = 'Mo-Th 12:00-23:00; Fr-Su 08:00-23:00';
  const result = parseHours(raw);

  assert.ok(result !== null);
  const hours = result as { timezone: string; days: Record<string, { status: string; periods: unknown[] }> };
  assert.equal(hours.timezone, 'Asia/Kolkata');
  assert.equal(hours.days.monday.status, 'open');
  assert.equal(hours.days.monday.periods.length, 1);
  assert.deepEqual(hours.days.monday.periods[0], { opens: '12:00', closes: '23:00', closesNextDay: false });
  assert.equal(hours.days.friday.status, 'open');
  assert.deepEqual(hours.days.friday.periods[0], { opens: '08:00', closes: '23:00', closesNextDay: false });
});

test('parseHours handles overnight hours correctly', () => {
  const raw = 'Mo-Su 11:00-02:00';
  const result = parseHours(raw);

  assert.ok(result !== null);
  const hours = result as { timezone: string; days: Record<string, { status: string; periods: unknown[] }> };
  assert.deepEqual(hours.days.monday.periods[0], { opens: '11:00', closes: '02:00', closesNextDay: true });
  assert.deepEqual(hours.days.sunday.periods[0], { opens: '11:00', closes: '02:00', closesNextDay: true });
});

test('parseHours normalizes midnight written as 24:00', () => {
  const result = parseHours('Mo-Su 07:00-24:00');

  assert.ok(result !== null);
  const hours = result as { days: Record<string, { periods: unknown[] }> };
  assert.deepEqual(hours.days.monday.periods[0], { opens: '07:00', closes: '00:00', closesNextDay: true });
});

test('parseHours returns null for empty string', () => {
  assert.equal(parseHours(''), null);
  assert.equal(parseHours('   '), null);
  assert.equal(parseHours(undefined), null);
});

test('coordinate representations must agree before mapping', () => {
  assert.equal(hasConsistentCoordinateRepresentations(fixtureRestaurantDetail), true);
  const conflicting = { ...fixtureRestaurantDetail, lat: fixtureRestaurantDetail.lat + 0.001 };
  assert.equal(hasConsistentCoordinateRepresentations(conflicting), false);
  assert.throws(() => mapRestaurantToBranch(conflicting), /coordinate representations conflict/);
});

test('mapRestaurantToBranch maps all fields correctly', () => {
  const branch = mapRestaurantToBranch(fixtureRestaurantDetail);

  assert.equal(branch.cafe_name, 'Soroco House');
  assert.equal(branch.branch_name, 'Soroco House - Anna Nagar');
  assert.equal(branch.address, '68/1, AD Block 2nd Street, Shanthi Colony, Anna Nagar West, Chennai, Tamil Nadu 600040');
  assert.equal(branch.area, 'Anna Nagar');
  assert.equal(branch.city, 'Chennai');
  assert.equal(branch.latitude, 13.083173);
  assert.equal(branch.longitude, 80.208870);
  assert.equal(branch.coordinate_source, 'indiarestros');
  assert.equal(branch.coordinates_verified_at, null);
  assert.equal(branch.rating_value, 4.3);
  assert.equal(branch.review_count, 822);
  assert.equal(branch.rating_source, 'zomato');
  assert.equal(branch.rating_verified_at, '2026-10-30T17:02:00Z');
  assert.equal(branch.price_level, 3);
  assert.equal(branch.cost_for_two_inr, 800);
  assert.equal(branch.parking_available, null);
  assert.ok(branch.opening_hours !== null);
  assert.equal(branch.catalog_source_name, 'indiarestros');
  assert.equal(branch.catalog_source_location_id, 'IRR-TEST123456');
  assert.equal(branch.catalog_source_url, 'https://indiarestros.com/r/soroco-house-anna-nagar-test123456');
  assert.equal(branch.status, 'draft');
  assert.equal(branch.editorial_summary, null);
  assert.equal(branch.featured, false);
});

test('mapRestaurantHitToBranch maps hit fields correctly', () => {
  const branch = mapRestaurantHitToBranch(fixtureRestaurantHit);

  assert.equal(branch.cafe_name, 'Soroco House');
  assert.equal(branch.address, '68/1, AD Block 2nd Street, Shanthi Colony, Anna Nagar West, Chennai, Tamil Nadu 600040');
  assert.equal(branch.latitude, 13.083173);
  assert.equal(branch.longitude, 80.208870);
  assert.equal(branch.coordinate_source, 'indiarestros');
  assert.equal(branch.price_level, 3);
  assert.equal(branch.cost_for_two_inr, 800);
});

test('mapRestaurantToBranch handles overnight hours', () => {
  const branch = mapRestaurantToBranch(fixtureOvernightHours);

  assert.ok(branch.opening_hours !== null);
  const hours = branch.opening_hours as { days: Record<string, { periods: unknown[] }> };
  const mondayPeriod = hours.days.monday.periods[0] as { closesNextDay: boolean };
  assert.equal(mondayPeriod.closesNextDay, true);
});

test('mapRestaurantToBranch handles missing hours', () => {
  const branch = mapRestaurantToBranch(fixtureNoHours);
  assert.equal(branch.opening_hours, null);
});

test('mapRestaurantToBranch handles minimal data with unknown values as NULL', () => {
  const branch = mapRestaurantToBranch(fixtureMinimalData);

  assert.equal(branch.rating_value, null);
  assert.equal(branch.review_count, null);
  assert.equal(branch.rating_source, null);
  assert.equal(branch.rating_verified_at, null);
  assert.equal(branch.price_level, null);
  assert.equal(branch.cost_for_two_inr, null);
  assert.equal(branch.coordinates_verified_at, null);
  assert.equal(branch.coordinate_source, 'indiarestros');
  assert.equal(branch.opening_hours, null);
});

test('mapPhotos creates photo records with pending approval', () => {
  const photos = mapPhotos(fixtureRestaurantDetail);

  assert.equal(photos.length, 2);
  assert.equal(photos[0].image_url, 'https://indiarestros.com/img/IRR-TEST123456/abc123-1200.webp');
  assert.equal(photos[0].thumbnail_url, 'https://indiarestros.com/img/IRR-TEST123456/abc123-480.webp');
  assert.equal(photos[0].source_name, 'swiggy');
  assert.equal(photos[0].approval_status, 'pending');
  assert.equal(photos[0].is_usable, false);
  assert.equal(photos[0].is_primary, false);
  assert.equal(photos[1].is_primary, false);
  assert.ok(photos[0].license_text === null);
  assert.ok(photos[0].license_url === null);
});