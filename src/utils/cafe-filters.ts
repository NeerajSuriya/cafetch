import type { Cafe } from '@/data/mock-cafes';

export type CafeLocation = {
  latitude: number;
  longitude: number;
};

export type SortOption = 'recommended' | 'nearest' | 'highest-rated' | 'budget-low' | 'budget-high';

export type CafeFilters = {
  minRating: number | null;
  maxPriceLevel: Cafe['priceLevel'] | null;
  maxDistanceKm: number | null;
  aestheticTags: string[];
  parkingOnly: boolean;
  openNow: boolean;
  sortBy: SortOption;
};

export function createDefaultCafeFilters(): CafeFilters {
  return {
    minRating: null,
    maxPriceLevel: null,
    maxDistanceKm: null,
    aestheticTags: [],
    parkingOnly: false,
    openNow: false,
    sortBy: 'recommended',
  };
}

export function countActiveCafeFilters(filters: CafeFilters) {
  return (
    Number(filters.minRating !== null) +
    Number(filters.maxPriceLevel !== null) +
    Number(filters.maxDistanceKm !== null) +
    Number(filters.aestheticTags.length > 0) +
    Number(filters.parkingOnly) +
    Number(filters.openNow)
  );
}

export function getActiveCafeFilterLabels(filters: CafeFilters): string[] {
  return [
    filters.minRating === null ? null : `${filters.minRating.toFixed(1)}+ rating`,
    filters.maxPriceLevel === null ? null : `${'₹'.repeat(filters.maxPriceLevel)} max`,
    filters.maxDistanceKm === null ? null : `Within ${filters.maxDistanceKm} km`,
    filters.parkingOnly ? 'Parking' : null,
    filters.openNow ? 'Open now' : null,
  ].filter((label): label is string => label !== null);
}

export function getSortLabel(sortBy: SortOption): string {
  return {
    recommended: 'Recommended',
    nearest: 'Nearest first',
    'highest-rated': 'Highest rated',
    'budget-low': 'Budget low to high',
    'budget-high': 'Budget high to low',
  }[sortBy];
}

export function distanceBetweenKm(left: CafeLocation, right: CafeLocation): number {
  const radians = Math.PI / 180;
  const latitudeA = left.latitude * radians;
  const latitudeB = right.latitude * radians;
  const dLatitude = (right.latitude - left.latitude) * radians;
  const dLongitude = (right.longitude - left.longitude) * radians;
  const haversine =
    Math.sin(dLatitude / 2) ** 2 +
    Math.cos(latitudeA) * Math.cos(latitudeB) * Math.sin(dLongitude / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

export type OpeningPeriod = {
  opens?: string;
  closes?: string;
  closesNextDay?: boolean;
};

export type OpeningHours = {
  days?: Record<string, { status?: string; periods?: OpeningPeriod[] }>;
};

export function isCafeOpenNow(openingHours: unknown, now = new Date()): boolean {
  if (!openingHours || typeof openingHours !== 'object') return false;
  const days = (openingHours as OpeningHours).days;
  if (!days || typeof days !== 'object') return false;

  const localNow = getChennaiTime(now);
  const dayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const dayName = dayNames[localNow.day];
  const previousDayName = dayNames[(localNow.day + 6) % 7];
  const minutes = localNow.minutes;

  const hasOpenPeriod = (day: string, predicate: (period: OpeningPeriod) => boolean) =>
    (days[day]?.periods ?? []).some(predicate);

  if (
    hasOpenPeriod(previousDayName, (period) => {
      const closes = timeToMinutes(period.closes);
      return period.closesNextDay === true && closes !== null && minutes < closes;
    })
  ) {
    return true;
  }

  return hasOpenPeriod(dayName, (period) => {
    const opens = timeToMinutes(period.opens);
    const closes = timeToMinutes(period.closes);
    if (opens === null || closes === null) return false;
    return period.closesNextDay ? minutes >= opens : minutes >= opens && minutes < closes;
  });
}

function getChennaiTime(now: Date) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(now);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    const day = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(
      String(values.weekday).toLowerCase()
    );
    return { day: day < 0 ? 0 : day, minutes: Number(values.hour) * 60 + Number(values.minute) };
  } catch {
    return { day: now.getDay(), minutes: now.getHours() * 60 + now.getMinutes() };
  }
}

function timeToMinutes(value: string | undefined): number | null {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return null;
  const [hours, minutes] = value.split(':').map(Number);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}
