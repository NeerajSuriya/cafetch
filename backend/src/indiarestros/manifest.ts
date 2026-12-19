import type { IndiaRestrosRestaurantDetail } from './types';
import {
  hasConsistentCoordinateRepresentations,
  mapPhotos,
  mapRestaurantToBranch,
  type MappedCafeBranch,
  type MappedPhoto,
} from './mapper';
import {
  createPhotoValidator,
  isStructurallyValidPhotoCandidate,
  resolvePhotoUrl,
  validatePhotoUrls,
  type PhotoValidator,
} from './photo-validation';

const INDIARESTROS_SOURCE = 'indiarestros';
const CHENNAI = 'chennai';
const PRIORITY_TERMS = ['coffee', 'roast', 'roastery', 'brunch', 'bakery', 'dessert', 'continental'];

export type ExistingBranchForReconciliation = {
  branchId: string;
  cafeId: string;
  cafeName: string;
  branchName: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: number | null;
  longitude: number | null;
  catalogSourceName: string | null;
  catalogSourceLocationId: string | null;
};

export type ManifestReconciliation = {
  existingBranchId: string | null;
  existingCafeId: string | null;
  method: 'source-id' | 'identity-and-coordinate' | null;
};

export type PhotoFirstSourceMetadata = {
  cuisines: string[];
  amenities: string[];
  phones: string[];
  website: string | null;
  service: IndiaRestrosRestaurantDetail['service'] | null;
  ratings: NonNullable<IndiaRestrosRestaurantDetail['ratings']>['external'];
  costForTwo: number | null;
  priceBand: number | null;
  hoursRaw: string | null;
  sourceRecords: IndiaRestrosRestaurantDetail['sources'];
  updated: string | null;
};

export type PhotoFirstManifestEntry = {
  sourceId: string;
  branch: MappedCafeBranch;
  sourceMetadata: PhotoFirstSourceMetadata;
  photos: MappedPhoto[];
  priorityScore: number;
  priorityReasons: string[];
  reconciliation: ManifestReconciliation;
  decision: 'eligible-for-review';
  photoReview: 'passed';
  usagePermission: 'unverified';
};

export type RejectedManifestEntry = {
  sourceId: string;
  name: string;
  reasons: string[];
};

export type PhotoFirstManifest = {
  generatedAt: string;
  search: {
    city: 'chennai';
    kind: 'cafe';
    requested: number;
    returned: number;
  };
  deduplicatedCount: number;
  duplicateCount: number;
  existingMatchCount: number;
  eligibleNewCount: number;
  photoReviewRequired: number;
  editorialReviewRequired: number;
  usagePermissionReviewRequired: number;
  estimatedApiRequests: number;
  photoUrlsChecked: number;
  photosAccepted: number;
  photosRejected: number;
  candidates: PhotoFirstManifestEntry[];
  rejected: RejectedManifestEntry[];
};

export function normalizeIdentity(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function identityTokens(value: string | null | undefined): Set<string> {
  return new Set(
    normalizeIdentity(value)
      .split(' ')
      .filter((token) => token.length > 2 && !['the', 'cafe', 'coffee', 'and'].includes(token))
  );
}

function distanceKm(
  latitudeA: number | null | undefined,
  longitudeA: number | null | undefined,
  latitudeB: number | null | undefined,
  longitudeB: number | null | undefined
): number | null {
  if (![latitudeA, longitudeA, latitudeB, longitudeB].every((value) => Number.isFinite(value))) {
    return null;
  }

  const radians = Math.PI / 180;
  const dLatitude = ((latitudeB as number) - (latitudeA as number)) * radians;
  const dLongitude = ((longitudeB as number) - (longitudeA as number)) * radians;
  const latitudeARadians = (latitudeA as number) * radians;
  const latitudeBRadians = (latitudeB as number) * radians;
  const haversine =
    Math.sin(dLatitude / 2) ** 2 +
    Math.cos(latitudeARadians) * Math.cos(latitudeBRadians) * Math.sin(dLongitude / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

function addressOverlap(left: string, right: string): number {
  const leftTokens = identityTokens(left);
  const rightTokens = identityTokens(right);
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;

  let shared = 0;
  for (const token of leftTokens) if (rightTokens.has(token)) shared++;
  return shared / Math.min(leftTokens.size, rightTokens.size);
}

export function isValidPhotoCandidate(
  photo: NonNullable<IndiaRestrosRestaurantDetail['photos']>[number]
): boolean {
  return isStructurallyValidPhotoCandidate(photo);
}

export function isVerifiedBranchCandidate(detail: IndiaRestrosRestaurantDetail): boolean {
  const address = detail.address;
  return Boolean(
    address &&
      typeof detail.kind === 'string' &&
      detail.kind.toLowerCase() === 'cafe' &&
      normalizeIdentity(address.city) === CHENNAI &&
      typeof detail.name === 'string' &&
      Boolean(detail.name.trim()) &&
      typeof address.street === 'string' &&
      Boolean(address.street.trim()) &&
      hasConsistentCoordinateRepresentations(detail)
  );
}

export function getCandidateRejectionReasons(
  detail: IndiaRestrosRestaurantDetail,
  validPhotoUrls?: ReadonlySet<string>
): string[] {
  const reasons: string[] = [];
  const coordinatesAreConsistent = hasConsistentCoordinateRepresentations(detail);
  if (!coordinatesAreConsistent) {
    reasons.push('IndiaRestros latitude/longitude and GeoJSON coordinates conflict');
  }
  if (!isVerifiedBranchCandidate(detail) && coordinatesAreConsistent) {
    reasons.push('branch identity or Chennai address/coordinates could not be verified');
  }
  const photos = detail.photos ?? [];
  const validPhotos = validPhotoUrls
    ? photos.filter((photo) => validPhotoUrls.has(photo.url))
    : photos.filter(isValidPhotoCandidate);
  if (photos.length === 0) reasons.push('no photographs returned');
  if (photos.length > 0 && validPhotos.length === 0) {
    reasons.push(validPhotoUrls
      ? 'photographs are inaccessible, not image content, undecodable, or structurally invalid'
      : 'photographs are missing metadata, have invalid URLs, or look like placeholders');
  }
  return reasons;
}

export function scorePhotoFirstCandidate(detail: IndiaRestrosRestaurantDetail): {
  score: number;
  reasons: string[];
} {
  const searchableText = normalizeIdentity([detail.name, ...detail.cuisines, ...detail.cuisine_labels].join(' '));
  const reasons: string[] = [];
  const photos = detail.photos ?? [];
  const photoScore = Math.min(photos.length, 10) * 10;
  let score = photoScore;
  if (photos.length > 0) reasons.push(`${photos.length} photos`);

  for (const term of PRIORITY_TERMS) {
    if (searchableText.includes(term)) {
      score += 8;
      reasons.push(term);
    }
  }

  const bestRating = (detail.ratings?.external ?? []).reduce(
    (best, rating) => (rating.count > best.count ? rating : best),
    { value: 0, count: 0 }
  );
  if (bestRating.count > 0) {
    score += Math.min(bestRating.count / 100, 10);
    reasons.push(`${bestRating.value.toFixed(1)} rating / ${bestRating.count} reviews`);
  }

  return { score, reasons: [...new Set(reasons)] };
}

export function reconcileExistingBranch(
  detail: IndiaRestrosRestaurantDetail,
  existing: ExistingBranchForReconciliation[]
): ManifestReconciliation {
  const sourceMatch = existing.find(
    (branch) =>
      branch.catalogSourceName === INDIARESTROS_SOURCE &&
      branch.catalogSourceLocationId === detail.id
  );
  if (sourceMatch) {
    return {
      existingBranchId: sourceMatch.branchId,
      existingCafeId: sourceMatch.cafeId,
      method: 'source-id',
    };
  }

  const name = normalizeIdentity(detail.name);
  const identityMatch = existing.find((branch) => {
    if (normalizeIdentity(branch.city) !== normalizeIdentity(detail.address.city)) return false;
    const distance = distanceKm(branch.latitude, branch.longitude, detail.lat, detail.lon);
    if (distance === null || distance > 0.25) return false;

    const exactName = normalizeIdentity(branch.cafeName) === name;
    const sharedAddress = addressOverlap(branch.address, detail.address.street) >= 0.15;
    const sharedNameToken = [...identityTokens(branch.cafeName)].some((token) => identityTokens(detail.name).has(token));
    return exactName || sharedAddress || sharedNameToken;
  });

  return identityMatch
    ? {
        existingBranchId: identityMatch.branchId,
        existingCafeId: identityMatch.cafeId,
        method: 'identity-and-coordinate',
      }
    : { existingBranchId: null, existingCafeId: null, method: null };
}

function mapSourceMetadata(detail: IndiaRestrosRestaurantDetail): PhotoFirstSourceMetadata {
  return {
    cuisines: detail.cuisines,
    amenities: detail.amenities,
    phones: detail.phones.map((phone) => phone.v),
    website: detail.website?.v ?? null,
    service: detail.service ?? null,
    ratings: detail.ratings?.external ?? [],
    costForTwo: detail.cost_for_two?.v ?? null,
    priceBand: detail.price_band ?? null,
    hoursRaw: detail.hours?.raw ?? null,
    sourceRecords: detail.sources,
    updated: detail.updated ?? null,
  };
}

export async function createPhotoFirstManifestEntry(
  detail: IndiaRestrosRestaurantDetail,
  existing: ExistingBranchForReconciliation[] = [],
  photoValidator: PhotoValidator = createPhotoValidator()
): Promise<PhotoFirstManifestEntry | RejectedManifestEntry> {
  const validPhotoUrls = await validatePhotoUrls(detail.photos ?? [], photoValidator);
  const rejectionReasons = getCandidateRejectionReasons(detail, validPhotoUrls);
  if (rejectionReasons.length > 0) {
    return { sourceId: detail.id, name: detail.name, reasons: rejectionReasons };
  }

  const priority = scorePhotoFirstCandidate(detail);
  const validPhotoIds = new Set(
    (detail.photos ?? [])
      .filter((photo) => validPhotoUrls.has(photo.url))
      .map((photo) => photo.url.split('/').pop())
      .filter((id): id is string => Boolean(id))
  );
  return {
    sourceId: detail.id,
    branch: mapRestaurantToBranch(detail),
    sourceMetadata: mapSourceMetadata(detail),
    photos: mapPhotos(detail)
      .filter((photo) => photo.source_photo_id && validPhotoIds.has(photo.source_photo_id))
      .map((photo) => ({
        ...photo,
        image_url: resolvePhotoUrl(photo.image_url),
        thumbnail_url: photo.thumbnail_url ? resolvePhotoUrl(photo.thumbnail_url) : null,
      })),
    priorityScore: priority.score,
    priorityReasons: priority.reasons,
    reconciliation: reconcileExistingBranch(detail, existing),
    decision: 'eligible-for-review',
    photoReview: 'passed',
    usagePermission: 'unverified',
  };
}

export function deduplicateManifestEntries(
  entries: Array<PhotoFirstManifestEntry | RejectedManifestEntry>
): Array<PhotoFirstManifestEntry | RejectedManifestEntry> {
  const bySourceId = new Map<string, PhotoFirstManifestEntry | RejectedManifestEntry>();

  for (const entry of entries) {
    const previous = bySourceId.get(entry.sourceId);
    if (
      !previous ||
      ('branch' in entry && !('branch' in previous)) ||
      ('branch' in entry && 'branch' in previous && entry.priorityScore > previous.priorityScore)
    ) {
      bySourceId.set(entry.sourceId, entry);
    }
  }

  const selected = new Map<string, PhotoFirstManifestEntry | RejectedManifestEntry>();
  for (const entry of bySourceId.values()) {
    const identity = 'branch' in entry
      ? `${normalizeIdentity(entry.branch.cafe_name)}|${normalizeIdentity(entry.branch.address)}`
      : `${normalizeIdentity(entry.name)}|${entry.sourceId}`;
    const previous = selected.get(identity);
    if (
      !previous ||
      ('branch' in entry && !('branch' in previous)) ||
      ('branch' in entry && 'branch' in previous && entry.priorityScore > previous.priorityScore)
    ) {
      selected.set(identity, entry);
    }
  }

  return [...selected.values()];
}

export async function buildPhotoFirstManifest(
  details: IndiaRestrosRestaurantDetail[],
  existing: ExistingBranchForReconciliation[] = [],
  requested = details.length,
  photoValidator: PhotoValidator = createPhotoValidator()
): Promise<PhotoFirstManifest> {
  const entries = [];
  for (const detail of details) {
    entries.push(await createPhotoFirstManifestEntry(detail, existing, photoValidator));
  }
  const deduplicated = deduplicateManifestEntries(entries);
  const candidates = deduplicated
    .filter((entry): entry is PhotoFirstManifestEntry => 'branch' in entry)
    .sort((left, right) => right.priorityScore - left.priorityScore);
  const rejected = deduplicated.filter((entry): entry is RejectedManifestEntry => !('branch' in entry));
  const existingMatchCount = candidates.filter((candidate) => candidate.reconciliation.existingBranchId !== null).length;
  const photoUrlsChecked = details.reduce((count, detail) => count + (detail.photos?.length ?? 0), 0);
  const photosAccepted = candidates.reduce((count, candidate) => count + candidate.photos.length, 0);

  return {
    generatedAt: new Date().toISOString(),
    search: { city: 'chennai', kind: 'cafe', requested, returned: details.length },
    deduplicatedCount: deduplicated.length,
    duplicateCount: details.length - deduplicated.length,
    existingMatchCount,
    eligibleNewCount: candidates.length - existingMatchCount,
    photoReviewRequired: 0,
    editorialReviewRequired: candidates.length,
    usagePermissionReviewRequired: candidates.length,
    estimatedApiRequests: Math.ceil(requested / 50) + details.length,
    photoUrlsChecked,
    photosAccepted,
    photosRejected: photoUrlsChecked - photosAccepted,
    candidates,
    rejected,
  };
}
