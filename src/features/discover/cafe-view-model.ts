import type { CafeBranch, EditorialTag, ListCafesResponse } from '@/api/client';
import type { CatalogueCuration, CuratedCafeBranch } from '@/features/curation/catalogue-curation';
import type { CafeFilters, CafeLocation, SortOption } from '../../utils/cafe-filters.ts';
import { distanceBetweenKm, isCafeOpenNow } from '../../utils/cafe-filters.ts';

export type DiscoverCafe = {
  id: string;
  name: string;
  cafeName: string;
  branchName: string | null;
  googlePlaceId?: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  rating: number | null;
  reviewCount: number | null;
  priceLevel: number | null;
  parkingAvailable: boolean | null;
  openingHours: unknown;
  editorialSummary: string | null;
  featured: boolean;
  primaryPhoto: CafeBranch['primaryPhoto'];
  photos: CafeBranch['photos'];
  tags: EditorialTag[];
  curation?: CatalogueCuration;
};

export function getCafeBranchDisplayName(cafeName: string, branchName: string | null): string | null {
  const brand = cafeName.trim();
  const branch = branchName?.trim();

  if (!branch || brand.toLowerCase() === branch.toLowerCase()) return null;
  if (branch.toLowerCase().startsWith(`${brand} - `.toLowerCase())) return null;
  return branch;
}

export function getCafeDisplayName(cafeName: string, branchName: string | null): string {
  const brand = cafeName.trim();
  const branch = getCafeBranchDisplayName(brand, branchName);

  return branch ? `${brand} — ${branch}` : brand;
}

export function toDiscoverCafe(branch: CafeBranch | CuratedCafeBranch): DiscoverCafe {
  return {
    id: branch.id,
    name: getCafeDisplayName(branch.cafe.name, branch.branchName),
    cafeName: branch.cafe.name,
    branchName: branch.branchName,
    ...(branch.googlePlaceId ? { googlePlaceId: branch.googlePlaceId } : {}),
    address: branch.address,
    area: branch.area,
    city: branch.city,
    latitude: branch.latitude,
    longitude: branch.longitude,
    rating: branch.ratingValue,
    reviewCount: branch.reviewCount,
    priceLevel: branch.priceLevel,
    parkingAvailable: branch.parkingAvailable,
    openingHours: branch.openingHours,
    editorialSummary: branch.editorialSummary,
    featured: branch.featured,
    primaryPhoto: branch.primaryPhoto ?? null,
    photos: Array.isArray(branch.photos) ? branch.photos : [],
    tags: branch.tags ?? [],
    ...('curation' in branch && branch.curation ? { curation: branch.curation } : {}),
  };
}

export function paginateDiscoverCafes(cafes: DiscoverCafe[], requestedPage: number, pageSize: number): { data: DiscoverCafe[]; pagination: ListCafesResponse['pagination'] } {
  const safePageSize = Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 30;
  const totalPages = Math.ceil(cafes.length / safePageSize);
  const page = totalPages === 0 ? 1 : Math.min(Math.max(requestedPage, 1), totalPages);
  const start = (page - 1) * safePageSize;

  return {
    data: cafes.slice(start, start + safePageSize),
    pagination: {
      page,
      pageSize: safePageSize,
      total: String(cafes.length),
      totalPages: String(totalPages),
      hasPrevious: page > 1,
      hasNext: page < totalPages,
    },
  };
}

export function getAvailableAreas(cafes: DiscoverCafe[]): string[] {
  return [...new Set(cafes.map((cafe) => cafe.area).filter((area): area is string => Boolean(area)))].sort();
}

export function getPopularAreas(cafes: DiscoverCafe[], limit = 6): string[] {
  const reviewCounts = new Map<string, number>();
  for (const cafe of cafes) {
    if (cafe.area) reviewCounts.set(cafe.area, (reviewCounts.get(cafe.area) ?? 0) + (cafe.reviewCount ?? 0));
  }

  return [...reviewCounts.entries()]
    .sort(([leftArea, leftReviews], [rightArea, rightReviews]) => rightReviews - leftReviews || leftArea.localeCompare(rightArea))
    .slice(0, limit)
    .map(([area]) => area);
}

export function getAvailableEditorialTags(cafes: DiscoverCafe[]): EditorialTag[] {
  const tags = new Map<string, EditorialTag>();
  for (const cafe of cafes) for (const tag of cafe.tags) tags.set(tag.slug, tag);
  return [...tags.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function filterDiscoverCafes(
  cafes: DiscoverCafe[],
  filters: CafeFilters,
  origin: CafeLocation | null = null,
  now = new Date()
): DiscoverCafe[] {
  return cafes.filter((cafe) => {
    const distanceKm = getDistance(cafe, origin);
    return (
      (filters.minRating === null || (cafe.rating !== null && cafe.rating >= filters.minRating)) &&
      (filters.maxPriceLevel === null || (cafe.priceLevel !== null && cafe.priceLevel <= filters.maxPriceLevel)) &&
      (filters.maxDistanceKm === null ||
        (distanceKm !== null && distanceKm <= filters.maxDistanceKm)) &&
      (filters.aestheticTags.length === 0 || cafe.tags.some((tag) => filters.aestheticTags.includes(tag.slug))) &&
      (!filters.parkingOnly || cafe.parkingAvailable === true) &&
      (!filters.openNow || isCafeOpenNow(cafe.openingHours, now))
    );
  });
}

export function sortDiscoverCafes(
  cafes: DiscoverCafe[],
  sortBy: SortOption,
  origin: CafeLocation | null = null
): DiscoverCafe[] {
  if (sortBy === 'recommended') {
    const hasCurationScores = cafes.some((cafe) => cafe.curation !== undefined);
    return hasCurationScores
      ? [...cafes].sort(
          (left, right) =>
            (right.curation?.rankScore ?? Number.NEGATIVE_INFINITY) -
              (left.curation?.rankScore ?? Number.NEGATIVE_INFINITY) ||
            compareNames(left, right)
        )
      : [...cafes];
  }

  return [...cafes].sort((left, right) => {
    if (sortBy === 'nearest') return compareNullable(getDistance(left, origin), getDistance(right, origin), 'asc') || compareNames(left, right);
    if (sortBy === 'highest-rated') return compareNullable(left.rating, right.rating, 'desc') || compareNames(left, right);
    if (sortBy === 'budget-low') return compareNullable(left.priceLevel, right.priceLevel, 'asc') || compareNames(left, right);
    if (sortBy === 'budget-high') return compareNullable(left.priceLevel, right.priceLevel, 'desc') || compareNames(left, right);
    return compareNames(left, right);
  });
}

export function searchDiscoverCafes(
  cafes: DiscoverCafe[],
  filters: CafeFilters,
  query: string,
  origin: CafeLocation | null = null,
  now = new Date()
): DiscoverCafe[] {
  const filtered = filterDiscoverCafes(cafes, filters, origin, now);
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return sortDiscoverCafes(filtered, filters.sortBy, origin);

  const matches = filtered
    .map((cafe) => ({ cafe, score: searchScore(cafe, normalizedQuery) }))
    .filter(({ score }) => score > 0)
    .sort((left, right) => right.score - left.score || compareNames(left.cafe, right.cafe))
    .map(({ cafe }) => cafe);

  return filters.sortBy === 'recommended' ? matches : sortDiscoverCafes(matches, filters.sortBy, origin);
}

export function getSearchSuggestions(
  cafes: DiscoverCafe[],
  query: string,
  recentSearches: string[] = [],
  limit = 6
): string[] {
  const normalizedQuery = normalize(query);
  const candidates = [
    ...recentSearches,
    ...cafes.flatMap((cafe) => [cafe.cafeName, cafe.area ?? '']),
  ].filter(Boolean);
  const unique = [...new Map(candidates.map((candidate) => [normalize(candidate), candidate])).values()];

  return unique
    .map((candidate) => ({
      candidate,
      score: normalizedQuery ? fuzzyTextScore(candidate, normalizedQuery) : 0,
      recentIndex: recentSearches.findIndex((recent) => normalize(recent) === normalize(candidate)),
    }))
    .filter(({ score }) => !normalizedQuery || score > 0)
    .sort((left, right) =>
      normalizedQuery
        ? right.score - left.score || left.candidate.localeCompare(right.candidate)
        : (left.recentIndex === -1 ? Number.MAX_SAFE_INTEGER : left.recentIndex) -
            (right.recentIndex === -1 ? Number.MAX_SAFE_INTEGER : right.recentIndex) ||
          left.candidate.localeCompare(right.candidate)
    )
    .slice(0, limit)
    .map(({ candidate }) => candidate);
}

export function countActiveDiscoverFilters(filters: CafeFilters): number {
  return (
    Number(filters.minRating !== null) +
    Number(filters.maxPriceLevel !== null) +
    Number(filters.maxDistanceKm !== null) +
    Number(filters.aestheticTags.length > 0) +
    Number(filters.parkingOnly) +
    Number(filters.openNow)
  );
}

function getDistance(cafe: DiscoverCafe, origin: CafeLocation | null): number | null {
  if (!origin || cafe.latitude === null || cafe.longitude === null) return null;
  return distanceBetweenKm(origin, { latitude: cafe.latitude, longitude: cafe.longitude });
}

function compareNullable(left: number | null, right: number | null, direction: 'asc' | 'desc'): number {
  if (left === null && right === null) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return direction === 'asc' ? left - right : right - left;
}

function compareNames(left: DiscoverCafe, right: DiscoverCafe): number {
  return left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
}

function searchScore(cafe: DiscoverCafe, query: string): number {
  const fields = [cafe.cafeName, cafe.branchName, cafe.area, cafe.address, cafe.city].filter(
    (value): value is string => Boolean(value)
  );
  const fieldText = normalize(fields.join(' '));
  const tokens = query.split(' ').filter(Boolean);
  if (!tokens.every((token) => fuzzyTextScore(fieldText, token) > 0)) return 0;

  let score = 0;
  for (const token of tokens) {
    if (normalize(cafe.cafeName).includes(token)) score += 100;
    else if (fieldText.includes(token)) score += 50;
    else score += 20;
  }
  return score;
}

function fuzzyTextScore(value: string, query: string): number {
  const normalizedValue = normalize(value);
  if (normalizedValue.includes(query)) return 100;

  return normalizedValue
    .split(' ')
    .filter(Boolean)
    .reduce((best, token) => {
      if (token.length >= 2 && query.length >= 2 && (token.startsWith(query) || query.startsWith(token))) {
        return Math.max(best, 70);
      }
      const distance = levenshtein(token, query);
      const threshold = Math.max(1, Math.floor(Math.max(token.length, query.length) * 0.3));
      return distance <= threshold ? Math.max(best, 40 - distance) : best;
    }, 0);
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

function levenshtein(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    let diagonal = previous[0] ?? 0;
    previous[0] = row;
    for (let column = 1; column <= right.length; column++) {
      const above = previous[column] ?? column;
      const next = left[row - 1] === right[column - 1]
        ? diagonal
        : 1 + Math.min(above, previous[column - 1] ?? column, diagonal);
      diagonal = above;
      previous[column] = next;
    }
  }
  return previous[right.length] ?? 0;
}
