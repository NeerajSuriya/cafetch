import { access, readFile, writeFile } from 'node:fs/promises';

import { closeDatabasePool, getDatabasePool } from '../database';
import { IndiaRestrosClient } from './client';
import {
  buildPhotoFirstManifest,
  deduplicateManifestEntries,
  type ExistingBranchForReconciliation,
  type PhotoFirstManifest,
  type PhotoFirstManifestEntry,
  type RejectedManifestEntry,
} from './manifest';
import { RequestRateLimiter } from './request-rate-limiter';
import {
  createPhotoValidator,
  isRetryablePhotoValidationResult,
  resolvePhotoUrl,
  type PhotoValidationResult,
  type PhotoValidator,
} from './photo-validation';
import type {
  IndiaRestrosRestaurantDetail,
  IndiaRestrosRestaurantHit,
} from './types';

const outputPath = process.env.PHOTO_FIRST_MANIFEST_PATH ?? '/tmp/cafetch-chennai-photo-first-manifest.json';
const localitySearchLimit = 50;
const localityPageLimit = readOptionalPositiveInteger('INDIARESTROS_MAX_LOCALITY_PAGES');
const detailLimit = readOptionalPositiveInteger('INDIARESTROS_MAX_DETAILS');
const detailBatchSize = readOptionalPositiveInteger('INDIARESTROS_DETAIL_BATCH_SIZE') ?? 25;
const configuredRateLimit = readOptionalPositiveInteger('INDIARESTROS_RATE_LIMIT_PER_MINUTE') ?? 90;
const rateLimitPerMinute = Math.min(configuredRateLimit, 119);

type LocalityCoverage = {
  slug: string;
  name: string;
  sourceCount: number;
  pagesFetched: number;
  returned: number;
  uniqueReturned: number;
  duplicateResults: number;
  truncated: boolean;
  completed: boolean;
  repeatedPage: boolean;
  nextOffset: number | null;
  pageSignatures: string[];
};

type DiscoveryState = {
  localityCount: number;
  localitySearchLimit: number;
  localityPageLimit: number | null;
  detailLimit: number | null;
  detailBatchSize: number;
  rateLimitPerMinute: number;
  localityCoverage: LocalityCoverage[];
  uniqueSearchHits: number;
  duplicateSearchResults: number;
  existingSourceMatches: number;
  noPhotoHits: number;
  detailCandidates: number;
  detailHits: number;
  detailSkipped: number;
  detailFetched: number;
  detailFailures: number;
  detailFailureRecords: Array<{ id: string; name: string; error: string }>;
  quotaPreflight: Record<string, string | number | null>;
  apiDocumentation: {
    rateLimit: string;
    requestCost: string;
    photoUsage: string;
  };
  apiUsage?: ReturnType<IndiaRestrosClient['getUsageSnapshot']>;
  cumulativeApiRequests?: number;
  photoValidationUniqueUrls: number;
  photoValidationValid: number;
  photoValidationRejected: number;
  photoValidationRejectionReasons: Record<string, number>;
};

type ResumeState = {
  discoveryHits: IndiaRestrosRestaurantHit[];
  details: IndiaRestrosRestaurantDetail[];
  photoValidation: Record<string, PhotoValidationResult>;
};

type ManifestDocument = PhotoFirstManifest & {
  discovery?: DiscoveryState;
  resume?: ResumeState;
};

type Locality = { slug: string; name: string; count: number };

type ManifestParts = {
  candidates: PhotoFirstManifestEntry[];
  rejected: RejectedManifestEntry[];
  duplicateCount: number;
};

type PhotoValidationStats = {
  recordCount: number;
  uniqueUrls: number;
  valid: number;
  rejected: number;
  rejectionReasons: Record<string, number>;
};

function restorePhotoValidation(previous: ManifestDocument | null): Map<string, PhotoValidationResult> {
  const cache = new Map(Object.entries(previous?.resume?.photoValidation ?? {}));
  // Legacy manifests persisted accepted mapped photos but not validation results.
  // Seed those known positives and recheck only legacy URLs with no result.
  for (const candidate of previous?.candidates ?? []) {
    for (const photo of candidate.photos) {
      try {
        cache.set(resolvePhotoUrl(photo.image_url), { valid: true });
      } catch {
        // The candidate could not have been mapped if its image URL was invalid.
      }
    }
  }
  return cache;
}

function createPersistentPhotoValidator(
  cache: Map<string, PhotoValidationResult>,
  rateLimiter: RequestRateLimiter,
): PhotoValidator {
  const validator = createPhotoValidator({ rateLimiter, maxRetries: 2 });
  return async (photo) => {
    let key: string;
    try {
      key = resolvePhotoUrl(photo.url);
    } catch {
      key = photo.url;
    }
    const cached = cache.get(key);
    if (cached && !isRetryablePhotoValidationResult(cached)) return cached;
    const result = await validator(photo);
    cache.set(key, result);
    return result;
  };
}

function getPhotoValidationStats(
  details: IndiaRestrosRestaurantDetail[],
  cache: Map<string, PhotoValidationResult>,
): PhotoValidationStats {
  const rejectionReasons: Record<string, number> = {};
  const referencedUrls = new Set<string>();
  let valid = 0;
  let rejected = 0;
  for (const detail of details) {
    for (const photo of detail.photos ?? []) {
      let key: string;
      try {
        key = resolvePhotoUrl(photo.url);
      } catch {
        key = photo.url;
      }
      referencedUrls.add(key);
      const result = cache.get(key);
      if (result?.valid) {
        valid++;
      } else {
        rejected++;
        const reason = result?.reason ?? 'photo validation result missing';
        rejectionReasons[reason] = (rejectionReasons[reason] ?? 0) + 1;
      }
    }
  }
  return {
    recordCount: valid + rejected,
    uniqueUrls: referencedUrls.size,
    valid,
    rejected,
    rejectionReasons,
  };
}

function readOptionalPositiveInteger(name: string): number | null {
  const raw = process.env[name];
  if (!raw) return null;
  const value = Number.parseInt(raw, 10);
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readPreviousManifest(): Promise<ManifestDocument | null> {
  if (!(await fileExists(outputPath))) return null;
  return JSON.parse(await readFile(outputPath, 'utf8')) as ManifestDocument;
}

async function loadExistingBranches(): Promise<ExistingBranchForReconciliation[]> {
  const result = await getDatabasePool().query<ExistingBranchForReconciliation>(`
    SELECT
      cafe_branches.id AS "branchId",
      cafes.id AS "cafeId",
      cafes.name AS "cafeName",
      cafe_branches.branch_name AS "branchName",
      cafe_branches.address,
      cafe_branches.area,
      cafe_branches.city,
      cafe_branches.latitude::double precision AS latitude,
      cafe_branches.longitude::double precision AS longitude,
      cafe_branches.catalog_source_name AS "catalogSourceName",
      cafe_branches.catalog_source_location_id AS "catalogSourceLocationId"
    FROM cafe_branches
    JOIN cafes ON cafes.id = cafe_branches.cafe_id
    WHERE cafe_branches.status <> 'archived'
      AND lower(cafe_branches.city) = 'chennai'
  `);

  return result.rows;
}

async function loadExistingStatusCounts(): Promise<Record<string, number>> {
  const result = await getDatabasePool().query<{ status: string; count: string }>(`
    SELECT status, count(*)::text AS count
    FROM cafe_branches
    WHERE lower(city) = 'chennai'
    GROUP BY status
    ORDER BY status
  `);
  return Object.fromEntries(result.rows.map((row) => [row.status, Number(row.count)]));
}

function restoreLocalities(previous: ManifestDocument | null): Locality[] | null {
  const coverage = previous?.discovery?.localityCoverage;
  if (!coverage || coverage.length === 0) return null;
  return coverage.map((locality) => ({
    slug: locality.slug,
    name: locality.name,
    count: locality.sourceCount,
  }));
}

function restoreCoverage(
  previous: ManifestDocument | null,
  localities: Locality[],
  rehydrateLegacyManifest = false,
): LocalityCoverage[] {
  const prior = rehydrateLegacyManifest
    ? new Map<string, LocalityCoverage>()
    : new Map(previous?.discovery?.localityCoverage?.map((entry) => [entry.slug, entry]));
  return localities.map((locality) => {
    const entry = prior.get(locality.slug);
    return entry
      ? {
          ...entry,
          completed: entry.completed ?? !entry.truncated,
          repeatedPage: entry.repeatedPage ?? false,
          nextOffset: entry.nextOffset ?? (entry.truncated ? entry.returned : null),
          pageSignatures: entry.pageSignatures ?? [],
        }
      : {
          slug: locality.slug,
          name: locality.name,
          sourceCount: locality.count,
          pagesFetched: 0,
          returned: 0,
          uniqueReturned: 0,
          duplicateResults: 0,
          truncated: false,
          completed: false,
          repeatedPage: false,
          nextOffset: 0,
          pageSignatures: [],
        };
  });
}

function restoreCompletedSourceIds(previous: ManifestDocument | null): Set<string> {
  // Only persisted detail payloads prove that a detail request completed. Manifest
  // entries can come from older runs without a corresponding saved detail.
  return new Set(previous?.resume?.details?.map((detail) => detail.id) ?? []);
}

function pageSignature(results: IndiaRestrosRestaurantHit[]): string {
  return results.map((result) => result.id).join('|');
}

async function writeCheckpoint(document: ManifestDocument): Promise<void> {
  await writeFile(outputPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
}

function manifestParts(manifest: PhotoFirstManifest | ManifestDocument | null): ManifestParts {
  return {
    candidates: manifest?.candidates ?? [],
    rejected: manifest?.rejected ?? [],
    duplicateCount: manifest?.duplicateCount ?? 0,
  };
}

function mergeManifestParts(base: ManifestParts, next: PhotoFirstManifest): ManifestParts {
  const entries = deduplicateManifestEntries([
    ...base.candidates,
    ...base.rejected,
    ...next.candidates,
    ...next.rejected,
  ]);
  const inputCount = base.candidates.length + base.rejected.length + next.candidates.length + next.rejected.length;
  return {
    candidates: entries.filter((entry): entry is PhotoFirstManifestEntry => 'branch' in entry),
    rejected: entries.filter((entry): entry is RejectedManifestEntry => !('branch' in entry)),
    duplicateCount: base.duplicateCount + next.duplicateCount + inputCount - entries.length,
  };
}

function buildDocument(
  previous: ManifestDocument | null,
  parts: ManifestParts,
  discovery: DiscoveryState,
  resume: ResumeState,
  photoStats: PhotoValidationStats,
  actualRequests: number,
): ManifestDocument {
  const existingMatchCount = parts.candidates.filter(
    (candidate) => candidate.reconciliation.existingBranchId !== null
  ).length;
  return {
    generatedAt: new Date().toISOString(),
    search: {
      city: 'chennai',
      kind: 'cafe',
      requested: discovery.uniqueSearchHits,
      returned: resume.details.length,
    },
    deduplicatedCount: parts.candidates.length + parts.rejected.length,
    duplicateCount: parts.duplicateCount,
    existingMatchCount,
    eligibleNewCount: parts.candidates.length - existingMatchCount,
    photoReviewRequired: 0,
    editorialReviewRequired: parts.candidates.length - existingMatchCount,
    usagePermissionReviewRequired: parts.candidates.length - existingMatchCount,
    estimatedApiRequests: (previous?.estimatedApiRequests ?? 0) + actualRequests,
    photoUrlsChecked: photoStats.recordCount,
    photosAccepted: photoStats.valid,
    photosRejected: photoStats.rejected,
    candidates: parts.candidates,
    rejected: parts.rejected,
    discovery,
    resume,
  } as ManifestDocument;
}

async function discoverLocalityHits(
  client: IndiaRestrosClient,
  localities: Locality[],
  previous: ManifestDocument | null,
  onCheckpoint: (coverage: LocalityCoverage[], hits: IndiaRestrosRestaurantHit[]) => Promise<void>,
): Promise<{ hits: IndiaRestrosRestaurantHit[]; coverage: LocalityCoverage[] }> {
  const hits = [...(previous?.resume?.discoveryHits ?? [])];
  const seenSourceIds = new Set(hits.map((hit) => hit.id));
  const coverage = restoreCoverage(
    previous,
    localities,
    Boolean(previous && !previous.resume?.discoveryHits),
  );

  for (const report of coverage) {
    if (report.completed) continue;

    let offset = report.nextOffset ?? report.returned;
    const localPageSignatures = new Set(report.pageSignatures);
    let pagesThisRun = 0;

    while (localityPageLimit === null || pagesThisRun < localityPageLimit) {
      const response = await client.searchRestaurants({
        city: 'chennai',
        kind: 'cafe',
        locality: report.slug,
        limit: localitySearchLimit,
        offset,
      });
      pagesThisRun++;
      const signature = pageSignature(response.results);
      if (localPageSignatures.has(signature)) {
        report.repeatedPage = true;
        report.completed = true;
        report.truncated = false;
        break;
      }
      localPageSignatures.add(signature);
      report.pageSignatures.push(signature);
      report.pagesFetched++;
      report.returned += response.results.length;

      for (const hit of response.results) {
        if (seenSourceIds.has(hit.id)) {
          report.duplicateResults++;
        } else {
          seenSourceIds.add(hit.id);
          hits.push(hit);
          report.uniqueReturned++;
        }
      }

      const nextOffset = response.next_offset;
      report.nextOffset = nextOffset ?? null;
      if (
        response.results.length === 0 ||
        nextOffset === undefined ||
        nextOffset <= offset ||
        response.results.length < localitySearchLimit
      ) {
        report.completed = true;
        report.truncated = false;
        report.nextOffset = null;
        break;
      }

      offset = nextOffset;
      report.truncated = true;
      await onCheckpoint(coverage, hits);
    }

    if (!report.completed) report.truncated = true;
    await onCheckpoint(coverage, hits);
  }

  return { hits, coverage };
}

function hasPhotoSignal(hit: IndiaRestrosRestaurantHit): boolean {
  // Unknown summary photo counts must be verified from detail, never silently excluded.
  return hit.photo_count !== 0 || (hit.photos?.length ?? 0) > 0 || Boolean(hit.photo);
}

function getObservedQuota(client: IndiaRestrosClient, previous: ManifestDocument | null): Record<string, string | number | null> {
  const headers = client.getUsageSnapshot().observedHeaders;
  const prior = previous?.discovery?.quotaPreflight;
  return {
    policy: headers['ratelimit-policy'] ?? prior?.policy ?? null,
    limit: headers['x-ratelimit-limit'] ?? prior?.limit ?? null,
    remaining: headers['x-ratelimit-remaining'] ?? prior?.remaining ?? null,
    resetSeconds: headers['x-ratelimit-reset'] ?? prior?.resetSeconds ?? null,
    requestCost: headers['x-request-cost'] ?? headers['x-cost'] ?? prior?.requestCost ?? null,
    quotaHeadersObserved: Object.keys(headers).length || Number(prior?.quotaHeadersObserved ?? 0),
  };
}

async function main() {
  const previous = await readPreviousManifest();
  const rateLimiter = new RequestRateLimiter(rateLimitPerMinute);
  const client = new IndiaRestrosClient({ maxRetries: 2, rateLimitPerMinute, rateLimiter });
  const [existing, existingStatusCounts] = await Promise.all([
    loadExistingBranches(),
    loadExistingStatusCounts(),
  ]);

  let localities = restoreLocalities(previous);
  if (!localities) {
    const places = await client.listPlaces({ type: 'locality', parent: 'city:chennai', limit: 500 });
    localities = places.results
      .filter((place) => place.type === 'locality')
      .map((place) => ({ slug: place.slug, name: place.name, count: place.count }))
      .sort((left, right) => left.slug.localeCompare(right.slug));
  }

  const preflightQuota = getObservedQuota(client, previous);
  const remaining = preflightQuota.remaining === null ? null : Number(preflightQuota.remaining);
  if (remaining !== null && remaining < 1 && client.getUsageSnapshot().requestCount === 0) {
    throw new Error('IndiaRestros quota preflight found no remaining requests; no locality searches were started.');
  }

  const existingSourceIds = new Set(
    existing
      .filter((branch) => branch.catalogSourceName === 'indiarestros' && branch.catalogSourceLocationId)
      .map((branch) => branch.catalogSourceLocationId as string)
  );
  const savedDetails = [...(previous?.resume?.details ?? [])];
  const details = [...savedDetails];
  const detailFailures = [...(previous?.discovery?.detailFailureRecords ?? [])];
  const photoValidationCache = restorePhotoValidation(previous);
  const photoValidator = createPersistentPhotoValidator(photoValidationCache, rateLimiter);
  let accumulatedParts: ManifestParts = savedDetails.length > 0
    ? { candidates: [], rejected: [], duplicateCount: 0 }
    : manifestParts(previous);
  let detailCandidatesCount = 0;
  let detailHitsCount = 0;
  let detailSkippedCount = 0;

  const makeDiscovery = (
    coverage: LocalityCoverage[],
    hits: IndiaRestrosRestaurantHit[],
  ): DiscoveryState => {
    const photoStats = getPhotoValidationStats(details, photoValidationCache);
    const usage = client.getUsageSnapshot();
    return {
      localityCount: localities!.length,
      localitySearchLimit,
      localityPageLimit,
      detailLimit,
      detailBatchSize,
      rateLimitPerMinute,
      localityCoverage: coverage,
      uniqueSearchHits: hits.length,
      duplicateSearchResults: coverage.reduce((total, locality) => total + locality.duplicateResults, 0),
      existingSourceMatches: hits.filter((hit) => existingSourceIds.has(hit.id)).length,
      noPhotoHits: hits.filter((hit) => hit.photo_count === 0).length,
      detailCandidates: detailCandidatesCount,
      detailHits: detailHitsCount,
      detailSkipped: detailSkippedCount,
      detailFetched: details.length,
      detailFailures: detailFailures.length,
      detailFailureRecords: detailFailures,
      quotaPreflight: preflightQuota,
      apiDocumentation: {
        rateLimit: '120 requests/minute per IP; no SLA or paid tier documented',
        requestCost: 'Free and keyless; no metered request cost or quota endpoint documented',
        photoUsage: 'Source attribution and licensing/editorial permission remain unverified until human review.',
      },
      apiUsage: usage,
      cumulativeApiRequests: (previous?.estimatedApiRequests ?? 0) + usage.requestCount,
      photoValidationUniqueUrls: photoStats.uniqueUrls,
      photoValidationValid: photoStats.valid,
      photoValidationRejected: photoStats.rejected,
      photoValidationRejectionReasons: photoStats.rejectionReasons,
    };
  };

  const writeCurrentCheckpoint = async (
    coverage: LocalityCoverage[],
    hits: IndiaRestrosRestaurantHit[],
  ) => {
    const usage = client.getUsageSnapshot();
    const discovery = makeDiscovery(coverage, hits);
    const photoStats = getPhotoValidationStats(details, photoValidationCache);
    await writeCheckpoint(buildDocument(
      previous,
      accumulatedParts,
      discovery,
      {
        discoveryHits: hits,
        details,
        photoValidation: Object.fromEntries(photoValidationCache),
      },
      photoStats,
      usage.requestCount,
    ));
  };

  const discoveryResult = await discoverLocalityHits(
    client,
    localities,
    previous,
    writeCurrentCheckpoint,
  );

  const completedDetailIds = restoreCompletedSourceIds(previous);
  const detailCandidates = discoveryResult.hits.filter(
    (hit) => hasPhotoSignal(hit) && !existingSourceIds.has(hit.id) && !completedDetailIds.has(hit.id)
  );
  const detailHits = detailLimit === null ? detailCandidates : detailCandidates.slice(0, detailLimit);
  detailCandidatesCount = detailCandidates.length + savedDetails.length;
  detailHitsCount = detailHits.length;
  detailSkippedCount = Math.max(0, detailCandidates.length - detailHits.length);

  const processDetailBatch = async (
    batch: IndiaRestrosRestaurantDetail[],
    coverage: LocalityCoverage[],
    hits: IndiaRestrosRestaurantHit[],
  ) => {
    if (batch.length > 0) {
      const nextManifest = await buildPhotoFirstManifest(batch, existing, batch.length, photoValidator);
      accumulatedParts = mergeManifestParts(accumulatedParts, nextManifest);
    }
    await writeCurrentCheckpoint(coverage, hits);
  };

  // Rehydrate the legacy detail checkpoint once. The persistent validator prevents
  // already validated URLs from being fetched again on later batches or resumes.
  for (let offset = 0; offset < savedDetails.length; offset += detailBatchSize) {
    await processDetailBatch(savedDetails.slice(offset, offset + detailBatchSize), discoveryResult.coverage, discoveryResult.hits);
  }

  for (let offset = 0; offset < detailHits.length; offset += detailBatchSize) {
    const batch = detailHits.slice(offset, offset + detailBatchSize);
    const fetchedDetails: IndiaRestrosRestaurantDetail[] = [];
    for (const hit of batch) {
      try {
        const detail = await client.getRestaurant(hit.id);
        details.push(detail);
        fetchedDetails.push(detail);
      } catch (error) {
        detailFailures.push({ id: hit.id, name: hit.name, error: String(error) });
        console.error(`Failed to fetch ${hit.name} (${hit.id}): ${String(error)}`);
      }
    }
    await processDetailBatch(fetchedDetails, discoveryResult.coverage, discoveryResult.hits);
  }

  const usage = client.getUsageSnapshot();
  const discovery = makeDiscovery(discoveryResult.coverage, discoveryResult.hits);
  const photoStats = getPhotoValidationStats(details, photoValidationCache);
  const document = buildDocument(
    previous,
    accumulatedParts,
    discovery,
    {
      discoveryHits: discoveryResult.hits,
      details,
      photoValidation: Object.fromEntries(photoValidationCache),
    },
    photoStats,
    usage.requestCount,
  );
  await writeCheckpoint(document);

  console.log(JSON.stringify({
    outputPath,
    localityCount: localities.length,
    localitySearches: usage.operations.searchRestaurants ?? 0,
    localityResults: discoveryResult.coverage.reduce((total, locality) => total + locality.returned, 0),
    uniqueSearchHits: discoveryResult.hits.length,
    duplicates: discovery.duplicateSearchResults + accumulatedParts.duplicateCount,
    existingBranches: existing.length,
    existingBranchStatusCounts: existingStatusCounts,
    existingMatches: accumulatedParts.candidates.filter((candidate) => candidate.reconciliation.existingBranchId !== null).length,
    eligibleNewCafes: document.eligibleNewCount,
    usagePermissionReviewRequired: document.usagePermissionReviewRequired,
    detailFetched: details.length,
    detailCandidates: discovery.detailCandidates,
    detailSkipped: discovery.detailSkipped,
    coverageComplete: discovery.detailSkipped === 0 && discovery.detailFailures === 0 && discovery.localityCoverage.every((locality) => locality.completed),
    rejected: document.rejected.length,
    rejectedNoPhoto: discovery.noPhotoHits,
    rejectedInvalidOrMissingData: document.rejected.length,
    detailFailures: discovery.detailFailures,
    photoUrlsChecked: document.photoUrlsChecked,
    validPhotos: document.photosAccepted,
    photosRejected: document.photosRejected,
    photoValidationRejectionReasons: discovery.photoValidationRejectionReasons,
    photoReviewRequired: document.photoReviewRequired,
    editorialReviewRequired: document.editorialReviewRequired,
    apiUsage: usage,
    cumulativeApiRequests: discovery.cumulativeApiRequests,
    quotaPreflight: preflightQuota,
    localityCoverage: discovery.localityCoverage,
  }, null, 2));
}

void main().catch((error) => {
  console.error(`Manifest generation failed: ${String(error)}`);
  process.exitCode = 1;
}).finally(closeDatabasePool);
