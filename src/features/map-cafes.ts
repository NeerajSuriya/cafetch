import type { CafeBranch } from '@/api/client';
import { getCafeBranchDisplayName } from './discover/cafe-view-model.ts';

export type MappableCafe = CafeBranch & {
  latitude: number;
  longitude: number;
};

export function hasMapCoordinates(cafe: CafeBranch): cafe is MappableCafe {
  return (
    typeof cafe.latitude === 'number' &&
    Number.isFinite(cafe.latitude) &&
    cafe.latitude >= -90 &&
    cafe.latitude <= 90 &&
    typeof cafe.longitude === 'number' &&
    Number.isFinite(cafe.longitude) &&
    cafe.longitude >= -180 &&
    cafe.longitude <= 180
  );
}

export function toMappableCafes(cafes: CafeBranch[]): MappableCafe[] {
  return cafes.filter(hasMapCoordinates);
}

export function mapCafeName(cafe: CafeBranch): string {
  const branchName = getCafeBranchDisplayName(cafe.cafe.name, cafe.branchName);
  return branchName ? `${cafe.cafe.name} · ${branchName}` : cafe.cafe.name;
}
