import type { CafeBranch } from '../../api/client.ts';
import type { CafeLocation } from '../../utils/cafe-filters.ts';
import { distanceBetweenKm } from '../../utils/cafe-filters.ts';

const NEARBY_RADIUS_KM = 5;
const DISTANCE_BAND_KM = 5;

export function shuffleCafes<T>(cafes: readonly T[], random = Math.random): T[] {
  const shuffled = [...cafes];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const randomIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[randomIndex]] = [shuffled[randomIndex], shuffled[index]];
  }
  return shuffled;
}

export function orderRecommendedCafes(
  cafes: readonly CafeBranch[],
  location: CafeLocation | null,
  random = Math.random
): CafeBranch[] {
  if (!location) return shuffleCafes(cafes, random);

  const nearby: CafeBranch[] = [];
  const bands = new Map<number, CafeBranch[]>();
  const withoutCoordinates: CafeBranch[] = [];

  for (const cafe of cafes) {
    if (cafe.latitude === null || cafe.longitude === null) {
      withoutCoordinates.push(cafe);
      continue;
    }

    const distanceKm = distanceBetweenKm(location, {
      latitude: cafe.latitude,
      longitude: cafe.longitude,
    });
    if (!Number.isFinite(distanceKm)) {
      withoutCoordinates.push(cafe);
    } else if (distanceKm <= NEARBY_RADIUS_KM) {
      nearby.push(cafe);
    } else {
      const band = Math.floor(distanceKm / DISTANCE_BAND_KM);
      bands.set(band, [...(bands.get(band) ?? []), cafe]);
    }
  }

  return [
    ...shuffleCafes(nearby, random),
    ...[...bands.entries()]
      .sort(([leftBand], [rightBand]) => leftBand - rightBand)
      .flatMap(([, bandCafes]) => shuffleCafes(bandCafes, random)),
    ...withoutCoordinates,
  ];
}
