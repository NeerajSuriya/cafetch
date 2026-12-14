import type {
  IndiaRestrosRestaurantDetail,
  IndiaRestrosRestaurantHit,
} from './types';

export interface MappedCafeBranch {
  cafe_name: string;
  branch_name: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  coordinate_source: string | null;
  coordinates_verified_at: string | null;
  rating_value: number | null;
  review_count: number | null;
  rating_source: string | null;
  rating_verified_at: string | null;
  price_level: number | null;
  cost_for_two_inr: number | null;
  parking_available: boolean | null;
  opening_hours: unknown | null;
  amenities: string[];
  catalog_source_name: string;
  catalog_source_location_id: string;
  catalog_source_url: string;
  status: 'draft' | 'published' | 'archived';
  publication_policy: 'personal-development' | 'public-release';
  editorial_summary: string | null;
  featured: boolean;
}

export interface MappedPhoto {
  image_url: string;
  thumbnail_url: string | null;
  source_name: string;
  source_photo_id: string | null | undefined;
  source_url: string;
  attribution_text: string | null;
  attribution_url: string | null;
  license_text: string | null;
  license_url: string | null;
  approval_status: 'pending' | 'approved';
  is_usable: boolean;
  position: number;
  is_primary: boolean;
  approved_at: string | null;
  approval_notes: string | null;
}

const KIND_TO_PRICE_LEVEL: Record<number, number | null> = {
  1: 1,
  2: 2,
  3: 3,
  4: 4,
};

export function pickBestRating(
  ratings: Array<{ src: string; value: number; count: number; url?: string }> | undefined
): { value: number; count: number; src: string; url?: string } | null {
  if (!ratings || ratings.length === 0) return null;

  const withCount = ratings.filter((r) => r.count > 0);
  const candidates = withCount.length > 0 ? withCount : ratings;

  candidates.sort((a, b) => b.count - a.count);
  return candidates[0] ?? null;
}

export function parseHours(rawHours: string | undefined): unknown | null {
  if (!rawHours || rawHours.trim() === '') return null;

  const days = [
    'monday',
    'tuesday',
    'wednesday',
    'thursday',
    'friday',
    'saturday',
    'sunday',
  ];

  const dayMap: Record<string, { opens: string; closes: string; closesNextDay: boolean }[]> = {};

  const parts = rawHours.split(';').map((p) => p.trim());

  for (const part of parts) {
    const match = part.match(
      /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-?(Mo|Tu|We|Th|Fr|Sa|Su))?\s+(\d{1,2}:\d{2})-(\d{1,2}:\d{2})$/i
    );

    if (!match) continue;

    const [, startDay, endDay, openTime, closeTime] = match;
    if (!startDay || !openTime || !closeTime) continue;

    const dayOrder = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
    const startIdx = dayOrder.indexOf(startDay);
    const endIdx = endDay ? dayOrder.indexOf(endDay) : startIdx;

    if (startIdx === -1 || endIdx === -1) continue;

    if (openTime === '24:00') continue;
    const normalizedOpenTime = openTime.padStart(5, '0');
    const normalizedCloseTime = closeTime === '24:00' ? '00:00' : closeTime.padStart(5, '0');
    const closesNextDay = closeTime === '24:00' || normalizedCloseTime <= normalizedOpenTime;

    for (let i = startIdx; i <= endIdx; i++) {
      const dayName = days[i];
      if (!dayName) continue;
      if (!dayMap[dayName]) dayMap[dayName] = [];
      dayMap[dayName].push({
        opens: normalizedOpenTime,
        closes: normalizedCloseTime,
        closesNextDay,
      });
    }
  }

  const result: Record<string, { status: string; periods: unknown[] }> = {};

  for (const day of days) {
    const periods = dayMap[day] ?? [];
    if (periods.length === 0) {
      result[day] = { status: 'unknown', periods: [] };
    } else {
      result[day] = {
        status: 'open',
        periods: periods.map((p) => ({
          opens: p.opens,
          closes: p.closes,
          closesNextDay: p.closesNextDay,
        })),
      };
    }
  }

  return {
    timezone: 'Asia/Kolkata',
    days: result,
  };
}

export function extractBranchName(name: string, locality?: string): string | null {
  if (!locality) return null;

  const locLower = locality.toLowerCase();
  const nameLower = name.toLowerCase();

  if (nameLower.includes(locLower)) {
    return name;
  }

  return `${name} - ${locality}`;
}

export function hasConsistentCoordinateRepresentations(
  detail: IndiaRestrosRestaurantDetail
): boolean {
  const coordinates = detail.geo?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length !== 2) return false;

  const [longitude, latitude] = coordinates;
  return (
    [detail.lat, detail.lon, latitude, longitude].every(Number.isFinite) &&
    detail.lat === latitude &&
    detail.lon === longitude
  );
}

export function mapRestaurantToBranch(
  detail: IndiaRestrosRestaurantDetail
): MappedCafeBranch {
  if (!hasConsistentCoordinateRepresentations(detail)) {
    throw new Error(`IndiaRestros coordinate representations conflict for ${detail.id}`);
  }

  const bestRating = pickBestRating(detail.ratings?.external);
  const priceLevel = KIND_TO_PRICE_LEVEL[detail.price_band] ?? null;
  const hours = parseHours(detail.hours?.raw);

  return {
    cafe_name: detail.name,
    branch_name: extractBranchName(detail.name, detail.address.locality),
    address: detail.address.street,
    area: detail.address.locality,
    city: detail.address.city,
    latitude: detail.geo.coordinates[1],
    longitude: detail.geo.coordinates[0],
    // The API response proves IndiaRestros returned these coordinates, not which upstream provider supplied them.
    coordinate_source: 'indiarestros',
    coordinates_verified_at: null,
    rating_value: bestRating?.value ?? null,
    review_count: bestRating?.count ?? null,
    rating_source: bestRating?.src ?? null,
    rating_verified_at: bestRating ? (detail.updated ?? null) : null,
    price_level: priceLevel,
    cost_for_two_inr: detail.cost_for_two?.v ?? null,
    parking_available: null,
    opening_hours: hours,
    amenities: [...new Set(detail.amenities ?? [])],
    catalog_source_name: 'indiarestros',
    catalog_source_location_id: detail.id,
    catalog_source_url: detail.url,
    status: 'draft',
    publication_policy: 'public-release',
    editorial_summary: null,
    featured: false,
  };
}

export function mapRestaurantHitToBranch(
  hit: IndiaRestrosRestaurantHit
): MappedCafeBranch {
  const bestRating = pickBestRating(hit.ratings_external);
  const priceLevel = KIND_TO_PRICE_LEVEL[hit.price_band] ?? null;
  const hours = parseHours(hit.hours);

  return {
    cafe_name: hit.name,
    branch_name: extractBranchName(hit.name, hit.locality),
    address: hit.address,
    area: hit.locality ?? null,
    city: hit.city,
    latitude: hit.lat,
    longitude: hit.lon,
    // The hit has no field-level provenance tying lat/lon to Google or another provider.
    coordinate_source: 'indiarestros',
    coordinates_verified_at: null,
    rating_value: bestRating?.value ?? null,
    review_count: bestRating?.count ?? null,
    rating_source: bestRating?.src ?? null,
    rating_verified_at: null,
    price_level: priceLevel,
    cost_for_two_inr: hit.cost_for_two ?? null,
    parking_available: null,
    opening_hours: hours,
    amenities: [],
    catalog_source_name: 'indiarestros',
    catalog_source_location_id: hit.id,
    catalog_source_url: hit.url,
    status: 'draft',
    publication_policy: 'public-release',
    editorial_summary: null,
    featured: false,
  };
}

export function mapPhotos(
  detail: IndiaRestrosRestaurantDetail
): MappedPhoto[] {
  return (detail.photos ?? []).map((photo, index) => ({
    image_url: `https://indiarestros.com${photo.url}`,
    thumbnail_url: `https://indiarestros.com${photo.thumb}`,
    source_name: photo.src,
    source_photo_id: photo.url.split('/').pop() ?? undefined,
    source_url: photo.src_url,
    attribution_text: photo.alt,
    attribution_url: null,
    license_text: null,
    license_url: null,
    approval_status: 'pending' as const,
    is_usable: false,
    position: index,
    // Pending photos cannot be primary or displayed under the database checks.
    is_primary: false,
    approved_at: null,
    approval_notes: null,
  }));
}

export function generateCafeId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const b6 = bytes[6];
  const b8 = bytes[8];
  if (b6 !== undefined) bytes[6] = (b6 & 0x0f) | 0x40;
  if (b8 !== undefined) bytes[8] = (b8 & 0x3f) | 0x80;
  const hex = Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return hex.replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

export function generateBranchId(): string {
  return generateCafeId();
}