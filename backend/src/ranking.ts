export const BAYESIAN_PRIOR_STRENGTH = 20;
export const POPULARITY_REVIEW_WEIGHT = 0.6;
export const POPULARITY_RATING_WEIGHT = 0.4;
export const AREA_REVIEW_WEIGHT = 0.4;
export const AREA_COUNT_WEIGHT = 0.25;
export const AREA_TOP_FIVE_WEIGHT = 0.25;
export const AREA_RATING_WEIGHT = 0.1;

type RankingCafe = {
  id: string;
  cafe_name: string;
  area: string | null;
  rating_value: string | number | null;
  review_count: number | null;
  price_level: number | null;
  parking_available: boolean | null;
};

export type RankedCafe<T extends RankingCafe> = T & {
  popularity_score: number;
  area_popularity_score: number | null;
};

export type CafeListFilters = {
  area?: string;
  minRating?: number;
  priceLevel?: number;
  parking?: boolean;
};

function finiteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function validRating(value: unknown): number | null {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed >= 0 && parsed <= 5 ? parsed : null;
}

function safeReviewCount(value: unknown): number {
  const parsed = finiteNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : 0;
}

function normalizedLog(value: number, maximum: number): number {
  const denominator = Math.log1p(maximum);
  return denominator > 0 ? Math.log1p(value) / denominator : 0;
}

function compareCafes(left: RankedCafe<RankingCafe>, right: RankedCafe<RankingCafe>): number {
  return (
    right.popularity_score - left.popularity_score ||
    safeReviewCount(right.review_count) - safeReviewCount(left.review_count) ||
    left.cafe_name.localeCompare(right.cafe_name) ||
    left.id.localeCompare(right.id)
  );
}

export function compareRankedCafes<T extends RankingCafe>(left: RankedCafe<T>, right: RankedCafe<T>): number {
  return compareCafes(left, right);
}

export function rankCatalogue<T extends RankingCafe>(rows: readonly T[]): RankedCafe<T>[] {
  const ratings = rows.map((row) => validRating(row.rating_value)).filter((rating): rating is number => rating !== null);
  const catalogueMean = ratings.length > 0 ? ratings.reduce((sum, rating) => sum + rating, 0) / ratings.length : null;
  const maximumReviewCount = rows.reduce((maximum, row) => Math.max(maximum, safeReviewCount(row.review_count)), 0);

  const ranked = rows.map((row) => {
    const rating = validRating(row.rating_value);
    const reviewCount = safeReviewCount(row.review_count);
    const bayesianRating =
      rating === null || catalogueMean === null
        ? null
        : (reviewCount * rating + BAYESIAN_PRIOR_STRENGTH * catalogueMean) /
          (reviewCount + BAYESIAN_PRIOR_STRENGTH);
    const popularity =
      POPULARITY_REVIEW_WEIGHT * normalizedLog(reviewCount, maximumReviewCount) +
      POPULARITY_RATING_WEIGHT * (bayesianRating === null ? 0 : bayesianRating / 5);

    return {
      ...row,
      popularity_score: popularity,
      area_popularity_score: null,
      bayesian_rating: bayesianRating,
    };
  });

  const areaRows = new Map<string, typeof ranked>();
  for (const row of ranked) {
    if (row.area === null) continue;
    const rowsForArea = areaRows.get(row.area) ?? [];
    rowsForArea.push(row);
    areaRows.set(row.area, rowsForArea);
  }

  const summaries = [...areaRows.entries()].map(([area, areaCafeRows]) => {
    const sorted = [...areaCafeRows].sort(compareCafes);
    const reviewCount = areaCafeRows.reduce((sum, row) => sum + safeReviewCount(row.review_count), 0);
    const bayesianRatings = areaCafeRows
      .map((row) => row.bayesian_rating)
      .filter((rating): rating is number => rating !== null);

    return {
      area,
      cafeCount: areaCafeRows.length,
      reviewCount,
      topFivePopularity: sorted.slice(0, 5).reduce((sum, row) => sum + row.popularity_score, 0),
      adjustedAverageRating:
        bayesianRatings.length > 0
          ? bayesianRatings.reduce((sum, rating) => sum + rating, 0) / bayesianRatings.length / 5
          : 0,
    };
  });

  const maximumAreaReviews = Math.max(0, ...summaries.map((summary) => summary.reviewCount));
  const maximumAreaCafeCount = Math.max(0, ...summaries.map((summary) => summary.cafeCount));
  const maximumAreaTopFivePopularity = Math.max(0, ...summaries.map((summary) => summary.topFivePopularity));
  const areaScores = new Map(
    summaries.map((summary) => [
      summary.area,
      AREA_REVIEW_WEIGHT * normalizedLog(summary.reviewCount, maximumAreaReviews) +
        AREA_COUNT_WEIGHT * (maximumAreaCafeCount > 0 ? summary.cafeCount / maximumAreaCafeCount : 0) +
        AREA_TOP_FIVE_WEIGHT *
          (maximumAreaTopFivePopularity > 0 ? summary.topFivePopularity / maximumAreaTopFivePopularity : 0) +
        AREA_RATING_WEIGHT * summary.adjustedAverageRating,
    ])
  );

  return ranked
    .map(({ bayesian_rating: bayesianRating, ...row }) => {
      void bayesianRating;
      return {
        ...row,
        area_popularity_score: row.area === null ? null : areaScores.get(row.area) ?? null,
      };
    })
    .sort(compareCafes) as RankedCafe<T>[];
}

export function matchesCafeFilters<T extends RankingCafe>(row: T, filters: CafeListFilters): boolean {
  const rating = validRating(row.rating_value);
  return (
    (filters.area === undefined || row.area === filters.area) &&
    (filters.minRating === undefined || (rating !== null && rating >= filters.minRating)) &&
    (filters.priceLevel === undefined || row.price_level === filters.priceLevel) &&
    (filters.parking === undefined || row.parking_available === filters.parking)
  );
}
