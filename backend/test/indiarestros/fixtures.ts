import type { IndiaRestrosClientLike } from '../../src/indiarestros/client';
import type {
  IndiaRestrosRestaurantListResponse,
  IndiaRestrosRestaurantDetail,
  IndiaRestrosRestaurantHit,
  IndiaRestrosPlacesResponse,
} from '../../src/indiarestros/types';

export const fixtureRestaurantHit: IndiaRestrosRestaurantHit = {
  id: 'IRR-TEST123456',
  name: 'Soroco House',
  kind: 'cafe',
  cuisines: ['coffee', 'pizza', 'american'],
  diet: null,
  locality: 'Anna Nagar',
  city: 'Chennai',
  state: 'Tamil Nadu',
  photo_count: 4,
  price_band: 3,
  confidence: 0.99,
  brand_slug: 'soroco-house',
  brand: 'Soroco House',
  lat: 13.083173,
  lon: 80.208870,
  phone: '+91 78275 01355',
  service: {
    dine_in: true,
    takeaway: true,
    delivery: true,
    delivery_only: false,
    kiosk: false,
    src: { dine_in: 'swiggy', takeaway: 'swiggy', delivery: 'swiggy' },
  },
  cost_for_two: 800,
  url: 'https://indiarestros.com/r/soroco-house-anna-nagar-test123456',
  kind_label: 'Cafe',
  address: '68/1, AD Block 2nd Street, Shanthi Colony, Anna Nagar West, Chennai, Tamil Nadu 600040',
  open_now: true,
  hours: 'Mo-Th 12:00-23:00; Fr-Su 08:00-23:00',
  rating_external: { src: 'zomato', value: 4.3, count: 822 },
  ratings_external: [
    { src: 'zomato', value: 4.3, count: 822 },
    { src: 'google', value: 4.0, count: 582 },
  ],
  menu_items: null,
  photo: 'https://indiarestros.com/img/IRR-TEST123456/abc123-480.webp',
  photos: [
    { thumb: 'https://indiarestros.com/img/IRR-TEST123456/abc123-480.webp', alt: 'Soroco House, cafe serving coffee, pizza, american in Anna Nagar, Chennai' },
    { thumb: 'https://indiarestros.com/img/IRR-TEST123456/def456-480.webp', alt: 'Soroco House, cafe serving coffee, pizza, american in Anna Nagar, Chennai' },
  ],
};

export const fixtureRestaurantDetail: IndiaRestrosRestaurantDetail = {
  id: 'IRR-TEST123456',
  path: '/r/soroco-house-anna-nagar-test123456',
  slug: 'soroco-house-anna-nagar',
  name: 'Soroco House',
  names: [],
  kind: 'cafe',
  cuisines: ['coffee', 'pizza', 'american'],
  diet: null,
  brand: 'Soroco House',
  geo: { type: 'Point', coordinates: [80.208870, 13.083173] },
  address: {
    street: '68/1, AD Block 2nd Street, Shanthi Colony, Anna Nagar West, Chennai, Tamil Nadu 600040',
    locality: 'Anna Nagar',
    city: 'Chennai',
    district: 'Chennai',
    state: 'Tamil Nadu',
    pincode: '600040',
  },
  city_slug: 'chennai',
  state_slug: 'tamil-nadu',
  locality_slug: 'anna-nagar',
  district_slug: 'chennai',
  phones: [{ v: '+91 78275 01355', src: 'google' }],
  website: { v: 'https://soroco.coffee', src: 'google' },
  emails: [],
  socials: [],
  hours: { raw: 'Mo-Th 12:00-23:00; Fr-Su 08:00-23:00', src: 'swiggy' },
  amenities: [],
  sources: [
    { src: 'google', id: 'ChIJ...', url: 'https://www.google.com/maps?cid=...' },
    { src: 'swiggy', id: '12345', url: 'https://www.swiggy.com/...' },
    { src: 'zomato', id: '67890', url: 'https://www.zomato.com/...' },
  ],
  cost_for_two: { v: 800, src: 'zomato' },
  price_band: 3,
  service: {
    dine_in: true,
    takeaway: true,
    delivery: true,
    delivery_only: false,
    kiosk: false,
    src: { dine_in: 'swiggy', takeaway: 'swiggy', delivery: 'swiggy' },
  },
  scores: { confidence: 0.99, completeness: 1 },
  rank: 95.5,
  status: 'open',
  updated: '2026-10-30T17:02:00Z',
  ratings: {
    external: [
      { src: 'zomato', value: 4.3, count: 822, url: 'https://www.zomato.com/...' },
      { src: 'google', value: 4.0, count: 582, url: 'https://www.google.com/...' },
    ],
  },
  photos: [
    {
      url: '/img/IRR-TEST123456/abc123-1200.webp',
      thumb: '/img/IRR-TEST123456/abc123-480.webp',
      src: 'swiggy',
      src_url: 'https://dineout-media-assets.swiggy.com/.../abc123.jpg',
      alt: 'Soroco House, cafe serving coffee, pizza, american in Anna Nagar, Chennai',
      w: 1080,
      h: 720,
      kind: 'photo',
    },
    {
      url: '/img/IRR-TEST123456/def456-1200.webp',
      thumb: '/img/IRR-TEST123456/def456-480.webp',
      src: 'swiggy',
      src_url: 'https://dineout-media-assets.swiggy.com/.../def456.jpg',
      alt: 'Soroco House, cafe serving coffee, pizza, american in Anna Nagar, Chennai',
      w: 1080,
      h: 720,
      kind: 'photo',
    },
  ],
  url: 'https://indiarestros.com/r/soroco-house-anna-nagar-test123456',
  kind_label: 'Cafe',
  cuisine_labels: ['Coffee', 'Pizza', 'American'],
  open_now: true,
  hours_parsed: [
    [[[720, 1380]]],
    [[[720, 1380]]],
    [[[720, 1380]]],
    [[[720, 1380]]],
    [],
    [[[480, 1380]]],
    [[[480, 1380]]],
  ],
  lat: 13.083173,
  lon: 80.208870,
  contact_direct: 'Call or message the restaurant directly. IndiaRestros takes no commission.',
};

export const fixtureListResponse: IndiaRestrosRestaurantListResponse = {
  results: [fixtureRestaurantHit],
  count: 1,
  offset: 0,
  next_offset: 1,
  kinds_breakdown: { cafe: 1 },
  total: 1,
};

export const fixtureOvernightHours: IndiaRestrosRestaurantDetail = {
  ...fixtureRestaurantDetail,
  id: 'IRR-OVERNIGHT123',
  name: 'KUP Budan House',
  address: {
    ...fixtureRestaurantDetail.address,
    street: 'No 31, Old/New Abhiramapuram 3rd St, Abiramapuram, Chennai, Tamil Nadu 600018',
    locality: 'Alwarpet',
    pincode: '600018',
  },
  hours: { raw: 'Mo-Su 11:00-02:00', src: 'zomato' },
  hours_parsed: [
    [[[660, 120], true]],
    [[[660, 120], true]],
    [[[660, 120], true]],
    [[[660, 120], true]],
    [[[660, 120], true]],
    [[[660, 120], true]],
    [[[660, 120], true]],
  ],
};

export const fixtureNoHours: IndiaRestrosRestaurantDetail = {
  ...fixtureRestaurantDetail,
  id: 'IRR-NOHOURS123',
  name: 'Deja Brew',
  address: {
    ...fixtureRestaurantDetail.address,
    street: '1069, 19th St, P Block, G Block, Anna Nagar West, Chennai, Tamil Nadu 600040',
    locality: 'Anna Nagar',
    pincode: '600040',
  },
  hours: { raw: '', src: '' },
  hours_parsed: [],
};

export const fixtureMinimalData: IndiaRestrosRestaurantDetail = {
  ...fixtureRestaurantDetail,
  id: 'IRR-MINIMAL123',
  name: 'Minimal Cafe',
  cuisines: [],
  diet: null,
  brand: null,
  address: {
    ...fixtureRestaurantDetail.address,
    street: '123 Test Street, Test Area, Chennai, Tamil Nadu 600001',
    locality: 'Test Area',
    pincode: '600001',
  },
  phones: [],
  website: undefined,
  hours: { raw: '', src: '' },
  cost_for_two: { v: null, src: '' },
  price_band: 0,
  ratings: { external: [] },
  photos: [],
  sources: [],
  hours_parsed: [],
  updated: '2026-01-01T00:00:00Z',
};

export function createMockClient(responses: Map<string, unknown>): IndiaRestrosClientLike {
  return {
    async searchRestaurants(
      params: Parameters<IndiaRestrosClientLike['searchRestaurants']>[0]
    ): Promise<IndiaRestrosRestaurantListResponse> {
      const response = responses.get(JSON.stringify(params));
      return response === undefined
        ? fixtureListResponse
        : response as IndiaRestrosRestaurantListResponse;
    },
    async getRestaurant(id: string): Promise<IndiaRestrosRestaurantDetail> {
      const response = responses.get(`detail:${id}`);
      return response === undefined
        ? fixtureRestaurantDetail
        : response as IndiaRestrosRestaurantDetail;
    },
    async listPlaces(): Promise<IndiaRestrosPlacesResponse> {
      return { results: [] };
    },
  };
}