import type { CafeBranch, EditorialTag } from '@/api/client';
import type { CafeFilters } from '@/utils/cafe-filters';

export type DiscoverCafe = {
  id: string;
  name: string;
  cafeName: string;
  branchName: string | null;
  address: string;
  area: string | null;
  city: string;
  rating: number | null;
  reviewCount: number | null;
  priceLevel: number | null;
  parkingAvailable: boolean | null;
  editorialSummary: string | null;
  featured: boolean;
  primaryPhoto: CafeBranch['primaryPhoto'];
  tags: EditorialTag[];
};

export function getCafeDisplayName(cafeName: string, branchName: string | null): string {
  const brand = cafeName.trim();
  const branch = branchName?.trim();

  if (!branch || brand.toLowerCase() === branch.toLowerCase()) {
    return brand;
  }

  return `${brand} — ${branch}`;
}

export function toDiscoverCafe(branch: CafeBranch): DiscoverCafe {
  return {
    id: branch.id,
    name: getCafeDisplayName(branch.cafe.name, branch.branchName),
    cafeName: branch.cafe.name,
    branchName: branch.branchName,
    address: branch.address,
    area: branch.area,
    city: branch.city,
    rating: branch.ratingValue,
    reviewCount: branch.reviewCount,
    priceLevel: branch.priceLevel,
    parkingAvailable: branch.parkingAvailable,
    editorialSummary: branch.editorialSummary,
    featured: branch.featured,
    primaryPhoto: branch.primaryPhoto ?? null,
    tags: branch.tags ?? [],
  };
}

export function getAvailableAreas(cafes: DiscoverCafe[]): string[] {
  return [...new Set(cafes.map((cafe) => cafe.area).filter((area): area is string => Boolean(area)))].sort();
}

export function getAvailableEditorialTags(cafes: DiscoverCafe[]): EditorialTag[] {
  const tags = new Map<string, EditorialTag>();

  for (const cafe of cafes) {
    for (const tag of cafe.tags) {
      tags.set(tag.slug, tag);
    }
  }

  return [...tags.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function filterDiscoverCafes(cafes: DiscoverCafe[], filters: CafeFilters): DiscoverCafe[] {
  return cafes.filter(
    (cafe) =>
      (filters.minRating === null || (cafe.rating !== null && cafe.rating >= filters.minRating)) &&
      (filters.maxPriceLevel === null ||
        (cafe.priceLevel !== null && cafe.priceLevel <= filters.maxPriceLevel)) &&
      (filters.aestheticTags.length === 0 ||
        cafe.tags.some((tag) => filters.aestheticTags.includes(tag.slug))) &&
      (!filters.parkingOnly || cafe.parkingAvailable === true)
  );
}

export function searchDiscoverCafes(cafes: DiscoverCafe[], filters: CafeFilters, query: string): DiscoverCafe[] {
  const normalizedQuery = query.trim().toLowerCase();

  return filterDiscoverCafes(cafes, filters).filter(
    (cafe) =>
      !normalizedQuery ||
      [cafe.cafeName, cafe.branchName, cafe.area, cafe.address, cafe.city].some(
        (value) => value?.toLowerCase().includes(normalizedQuery)
      )
  );
}

export function countActiveDiscoverFilters(filters: CafeFilters): number {
  return (
    Number(filters.minRating !== null) +
    Number(filters.maxPriceLevel !== null) +
    Number(filters.aestheticTags.length > 0) +
    Number(filters.parkingOnly)
  );
}
