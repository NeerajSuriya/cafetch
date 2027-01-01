import type { IndiaRestrosRestaurantDetail } from './types';
import {
  createIndiaRestrosClient,
} from './client';
import type { IndiaRestrosClientLike } from './client';
import {
  mapRestaurantToBranch,
  mapPhotos,
  generateCafeId,
  generateBranchId,
  MappedCafeBranch,
  MappedPhoto,
} from './mapper';
import { getCandidateRejectionReasons } from './manifest';
import {
  createPhotoValidator,
  validatePhotoUrls,
  type PhotoValidator,
} from './photo-validation';

export type ImportPolicy = 'personal-development' | 'public-release';

export type CoordinateVerification = {
  latitude: number;
  longitude: number;
  source: string;
  verifiedAt: string;
  scope: string;
};

export interface ImportDatabaseClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[]
  ): Promise<{ rows: T[] }>;
  release(): void;
}

export interface ImportDatabasePool {
  connect(): Promise<ImportDatabaseClient>;
}

export type ManifestImportEntry = {
  sourceId: string;
  branch: MappedCafeBranch;
  photos: MappedPhoto[];
};

export interface ImporterOptions {
  client?: IndiaRestrosClientLike;
  pool?: ImportDatabasePool;
  /** Use a prevalidated manifest instead of fetching and validating source photos again. */
  manifestEntries?: readonly ManifestImportEntry[];
  /** Approve every prevalidated manifest photo for the private-development app. */
  approveAllPhotos?: boolean;
  /** Join an outer batch transaction; the caller owns BEGIN/COMMIT/ROLLBACK. */
  transactionClient?: ImportDatabaseClient;
  dryRun?: boolean;
  policy?: ImportPolicy;
  /** Required only for public-release imports. */
  licenseApproved?: boolean;
  sourceLocationIds?: ReadonlySet<string>;
  approvedPhotoSelections?: ReadonlyMap<string, string>;
  coordinateVerifications?: ReadonlyMap<string, CoordinateVerification>;
  photoValidator?: PhotoValidator;
  /** List offset to process, useful for bounded catalogue expansion batches. */
  startOffset?: number;
  batchSize?: number;
  maxBranches?: number;
  log?: (message: string) => void;
}

export interface ImportResult {
  branchesProcessed: number;
  branchesCreated: number;
  branchesUpdated: number;
  branchesSkipped: number;
  photosProcessed: number;
  rejectedBranches: Array<{ id: string; name: string; reasons: string[] }>;
  errors: string[];
  dryRun: boolean;
}

export interface DryRunResult extends ImportResult {
  sampleBranch: MappedCafeBranch | null;
  samplePhotos: MappedPhoto[];
}

const CHENNAI_CITY_SLUG = 'chennai';
const CAFE_KIND = 'cafe';

export class IndiaRestrosImporter {
  private readonly client: IndiaRestrosClientLike;
  private readonly pool: ImportDatabasePool | undefined;
  private readonly manifestEntries: readonly ManifestImportEntry[] | undefined;
  private readonly approveAllPhotos: boolean;
  private readonly transactionClient: ImportDatabaseClient | undefined;
  private readonly dryRun: boolean;
  private readonly policy: ImportPolicy;
  private readonly licenseApproved: boolean;
  private readonly sourceLocationIds: ReadonlySet<string> | undefined;
  private readonly approvedPhotoSelections: ReadonlyMap<string, string>;
  private readonly coordinateVerifications: ReadonlyMap<string, CoordinateVerification>;
  private readonly photoValidator: PhotoValidator;
  private readonly autoApproveDevelopmentPhotos: boolean;
  private readonly startOffset: number;
  private readonly batchSize: number;
  private readonly maxBranches: number;
  private readonly log: (message: string) => void;

  constructor(options: ImporterOptions = {}) {
    this.client = options.client ?? createIndiaRestrosClient();
    this.pool = options.pool;
    this.manifestEntries = options.manifestEntries;
    this.approveAllPhotos = options.approveAllPhotos ?? false;
    this.transactionClient = options.transactionClient;
    this.dryRun = options.dryRun ?? false;
    this.policy = options.policy ?? (process.env.INDIARESTROS_IMPORT_POLICY as ImportPolicy | undefined) ?? 'public-release';
    if (this.policy !== 'personal-development' && this.policy !== 'public-release') {
      throw new Error(`Unsupported IndiaRestros import policy: ${this.policy}`);
    }
    this.licenseApproved = options.licenseApproved ?? process.env.INDIARESTROS_LICENSE_APPROVED === 'true';
    this.sourceLocationIds = options.sourceLocationIds;
    this.approvedPhotoSelections = options.approvedPhotoSelections ?? new Map();
    this.coordinateVerifications = options.coordinateVerifications ?? new Map();
    this.photoValidator = options.photoValidator ?? createPhotoValidator();
    this.autoApproveDevelopmentPhotos = (process.env.NODE_ENV ?? 'development') === 'development' && this.policy === 'personal-development';
    this.startOffset = options.startOffset ?? 0;
    if (!Number.isSafeInteger(this.startOffset) || this.startOffset < 0) {
      throw new Error('startOffset must be a non-negative integer.');
    }
    this.batchSize = options.batchSize ?? 50;
    this.maxBranches = options.maxBranches ?? options.sourceLocationIds?.size ?? 50;
    this.log = options.log ?? ((msg) => console.log(`[importer] ${msg}`));
  }

  async importChennaiCafes(): Promise<ImportResult> {
    const result: ImportResult = {
      branchesProcessed: 0,
      branchesCreated: 0,
      branchesUpdated: 0,
      branchesSkipped: 0,
      photosProcessed: 0,
      rejectedBranches: [],
      errors: [],
      dryRun: this.dryRun,
    };

    this.log(`Starting Chennai cafés import (dryRun: ${this.dryRun})`);

    if (!this.dryRun && this.policy === 'public-release' && !this.licenseApproved) {
      const message =
        'Blocked IndiaRestros public-release import: licensing approval is required (set INDIARESTROS_LICENSE_APPROVED=true only after approval).';
      this.log(message);
      result.errors.push(message);
      return result;
    }

    if (!this.dryRun && this.policy === 'personal-development') {
      this.log('Personal-development import: source URLs are retained and public-release rights are not asserted.');
    }

    if (this.manifestEntries) {
      for (const entry of this.manifestEntries.slice(0, this.maxBranches)) {
        if (this.sourceLocationIds && !this.sourceLocationIds.has(entry.sourceId)) continue;
        try {
          await this.processManifestEntry(entry, result);
        } catch (error) {
          const msg = `Failed to process ${entry.branch.cafe_name} (${entry.sourceId}): ${error}`;
          this.log(msg);
          result.errors.push(msg);
        }
        result.branchesProcessed++;
      }
      this.log(
        `Import complete: ${result.branchesCreated} created, ${result.branchesUpdated} updated, ${result.branchesSkipped} skipped, ${result.photosProcessed} photos, ${result.errors.length} errors`
      );
      return result;
    }

    let offset = this.startOffset;
    let hasMore = true;

    while (hasMore && result.branchesProcessed < this.maxBranches) {
      const limit = Math.min(this.batchSize, this.maxBranches - result.branchesProcessed);

      try {
        const listResponse = await this.client.searchRestaurants({
          city: CHENNAI_CITY_SLUG,
          kind: CAFE_KIND,
          limit,
          offset,
        });

        if (!listResponse.results || listResponse.results.length === 0) {
          hasMore = false;
          break;
        }

        for (const hit of listResponse.results) {
          if (result.branchesProcessed >= this.maxBranches) break;
          if (this.sourceLocationIds && !this.sourceLocationIds.has(hit.id)) continue;

          try {
            const detail = await this.client.getRestaurant(hit.id);
            await this.processBranch(detail, result);
          } catch (error) {
            const msg = `Failed to process ${hit.name} (${hit.id}): ${error}`;
            this.log(msg);
            result.errors.push(msg);
          }

          result.branchesProcessed++;
        }

        offset += listResponse.results.length;
        hasMore = listResponse.results.length >= limit && !!listResponse.next_offset;
      } catch (error) {
        const msg = `Failed to fetch page at offset ${offset}: ${error}`;
        this.log(msg);
        result.errors.push(msg);
        break;
      }
    }

    this.log(
      `Import complete: ${result.branchesCreated} created, ${result.branchesUpdated} updated, ${result.branchesSkipped} skipped, ${result.photosProcessed} photos, ${result.errors.length} errors`
    );

    return result;
  }

  private async processManifestEntry(
    entry: ManifestImportEntry,
    result: ImportResult
  ): Promise<void> {
    const approvedAt = new Date().toISOString();
    const photos = entry.photos.map((photo) => ({
      ...photo,
      approval_status: 'approved' as const,
      is_usable: true,
      is_primary: false,
      approved_at: approvedAt,
      approval_notes: 'Approved for private personal-use development; source URL retained.',
    }));
    await this.processBranch(
      null,
      result,
      { ...entry.branch, publication_policy: this.policy },
      photos,
    );
  }

  private async processBranch(
    detail: IndiaRestrosRestaurantDetail | null,
    result: ImportResult,
    mappedBranchOverride?: MappedCafeBranch,
    mappedPhotosOverride?: MappedPhoto[],
  ): Promise<void> {
    const validPhotoUrls = mappedPhotosOverride
      ? new Set<string>()
      : await validatePhotoUrls(detail?.photos ?? [], this.photoValidator);
    const rejectionReasons = mappedPhotosOverride
      ? []
      : getCandidateRejectionReasons(detail!, validPhotoUrls);
    const coordinateVerification = detail ? this.coordinateVerifications.get(detail.id) : undefined;
    const hasValidCoordinateVerification = Boolean(
      coordinateVerification &&
      coordinateVerification.scope === 'venue' &&
      Number.isFinite(coordinateVerification.latitude) &&
      Number.isFinite(coordinateVerification.longitude) &&
      coordinateVerification.latitude >= -90 &&
      coordinateVerification.latitude <= 90 &&
      coordinateVerification.longitude >= -180 &&
      coordinateVerification.longitude <= 180
    );
    const sourceId = detail?.id ?? mappedBranchOverride?.catalog_source_location_id;
    const sourceName = detail?.name ?? mappedBranchOverride?.cafe_name ?? sourceId ?? 'unknown';
    const selectedPhotoId = sourceId ? this.approvedPhotoSelections.get(sourceId) : undefined;
    if (rejectionReasons.length > 0) {
      result.branchesSkipped++;
      result.rejectedBranches.push({ id: sourceId ?? 'unknown', name: sourceName, reasons: rejectionReasons });
      this.log(`Skipping ${sourceName} (${sourceId ?? 'unknown'}): ${rejectionReasons.join('; ')}`);
      return;
    }
    if (
      detail &&
      this.sourceLocationIds &&
      this.policy === 'public-release' &&
      !hasValidCoordinateVerification
    ) {
      result.branchesSkipped++;
      result.rejectedBranches.push({
        id: detail.id,
        name: detail.name,
        reasons: ['independent venue coordinate verification is required for public release'],
      });
      this.log(`Skipping ${detail.name} (${detail.id}): independent venue coordinate verification is required for public release`);
      return;
    }
    if (
      this.sourceLocationIds &&
      !selectedPhotoId &&
      !this.autoApproveDevelopmentPhotos &&
      !this.approveAllPhotos
    ) {
      result.branchesSkipped++;
      result.rejectedBranches.push({
        id: sourceId ?? 'unknown',
        name: sourceName,
        reasons: ['approved photo selection is required'],
      });
      this.log(`Skipping ${sourceName} (${sourceId ?? 'unknown'}): approved photo selection is required`);
      return;
    }

    const mappedBranch = mappedBranchOverride ?? mapRestaurantToBranch(detail!);
    mappedBranch.publication_policy = this.policy;
    if (hasValidCoordinateVerification && coordinateVerification) {
      mappedBranch.latitude = coordinateVerification.latitude;
      mappedBranch.longitude = coordinateVerification.longitude;
      mappedBranch.coordinate_source = coordinateVerification.source;
      mappedBranch.coordinates_verified_at = coordinateVerification.verifiedAt;
    }
    const approvalNotes = this.policy === 'personal-development'
      ? 'Approved for private personal-use development only; public-release rights require a separate review.'
      : 'Approved for public release after documented licensing approval.';
    const validPhotoIds = new Set(
      (detail?.photos ?? [])
        .filter((photo) => validPhotoUrls.has(photo.url))
        .map((photo) => photo.url.split('/').pop())
        .filter((id): id is string => Boolean(id))
    );
    const mappedPhotos = mappedPhotosOverride ?? mapPhotos(detail!)
      .filter((photo) => photo.source_photo_id && validPhotoIds.has(photo.source_photo_id))
      .map((photo) => {
        const isSelected = Boolean(selectedPhotoId && photo.source_photo_id === selectedPhotoId);
        const canApproveSelectedPhoto = isSelected && (this.policy === 'personal-development' || this.licenseApproved);
        if (!canApproveSelectedPhoto && !this.autoApproveDevelopmentPhotos) return photo;
        return {
          ...photo,
          approval_status: 'approved' as const,
          is_usable: true,
          // Development imports approve every photo but never choose or replace a cover.
          is_primary: this.autoApproveDevelopmentPhotos ? false : isSelected,
          approved_at: new Date().toISOString(),
          approval_notes: this.autoApproveDevelopmentPhotos ? null : approvalNotes,
        };
      });
    mappedBranch.status = this.sourceLocationIds ? 'published' : mappedBranch.status;

    if (this.dryRun) {
      this.log(
        `DRY-RUN: Would upsert branch: ${mappedBranch.cafe_name} (${mappedBranch.area})`
      );
      result.branchesCreated++;
      result.photosProcessed += mappedPhotos.length;
      return;
    }

    if (!this.pool && !this.transactionClient) {
      throw new Error('Database pool required for non-dry-run mode');
    }

    const client = this.transactionClient ?? await this.pool!.connect();
    const ownsTransaction = !this.transactionClient;
    try {
      if (ownsTransaction) await client.query('BEGIN');

      const existingCafe = await client.query<{ id: string }>(
        `SELECT id FROM cafes WHERE id IN (
          SELECT cafe_id FROM cafe_branches WHERE catalog_source_name = 'indiarestros' AND catalog_source_location_id = $1
        )`,
        [sourceId]
      );

      let cafeId: string;
      let branchId: string;

      const existingCafeRow = existingCafe.rows[0];
      if (existingCafeRow) {
        cafeId = existingCafeRow.id;
      } else {
        cafeId = generateCafeId();
        await client.query(
          `INSERT INTO cafes (id, name, created_at, updated_at) VALUES ($1, $2, now(), now())`,
          [cafeId, mappedBranch.cafe_name]
        );
      }

      const existingBranch = await client.query<{ id: string }>(
        `SELECT id FROM cafe_branches WHERE catalog_source_name = 'indiarestros' AND catalog_source_location_id = $1`,
        [sourceId]
      );

      const existingBranchRow = existingBranch.rows[0];
      if (existingBranchRow) {
        branchId = existingBranchRow.id;
        await client.query(
          `UPDATE cafe_branches SET
            cafe_id = $1,
            branch_name = $2,
            address = $3,
            area = $4,
            city = $5,
            latitude = $6,
            longitude = $7,
            coordinate_source = $8,
            coordinates_verified_at = $9,
            rating_value = $10,
            review_count = $11,
            rating_source = $12,
            rating_verified_at = $13,
            price_level = $14,
            cost_for_two_inr = $15,
            parking_available = $16,
            opening_hours = $17,
            catalog_source_name = $18,
            catalog_source_location_id = $19,
            catalog_source_url = $20,
            status = $21,
            publication_policy = $22,
            editorial_summary = $23,
            featured = $24,
            updated_at = now()
          WHERE id = $25`,
          [
            cafeId,
            mappedBranch.branch_name,
            mappedBranch.address,
            mappedBranch.area,
            mappedBranch.city,
            mappedBranch.latitude,
            mappedBranch.longitude,
            mappedBranch.coordinate_source,
            mappedBranch.coordinates_verified_at,
            mappedBranch.rating_value,
            mappedBranch.review_count,
            mappedBranch.rating_source,
            mappedBranch.rating_verified_at,
            mappedBranch.price_level,
            mappedBranch.cost_for_two_inr,
            mappedBranch.parking_available,
            mappedBranch.opening_hours ? JSON.stringify(mappedBranch.opening_hours) : null,
            mappedBranch.catalog_source_name,
            mappedBranch.catalog_source_location_id,
            mappedBranch.catalog_source_url,
            mappedBranch.status,
            mappedBranch.publication_policy,
            mappedBranch.editorial_summary,
            mappedBranch.featured,
            branchId,
          ]
        );
        result.branchesUpdated++;

      } else {
        branchId = generateBranchId();
        await client.query(
          `INSERT INTO cafe_branches (
            id, cafe_id, branch_name, address, area, city,
            latitude, longitude, coordinate_source, coordinates_verified_at,
            rating_value, review_count, rating_source, rating_verified_at,
            price_level, cost_for_two_inr, parking_available, opening_hours,
            catalog_source_name, catalog_source_location_id, catalog_source_url,
            status, publication_policy, editorial_summary, featured, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,now(),now())`,
          [
            branchId,
            cafeId,
            mappedBranch.branch_name,
            mappedBranch.address,
            mappedBranch.area,
            mappedBranch.city,
            mappedBranch.latitude,
            mappedBranch.longitude,
            mappedBranch.coordinate_source,
            mappedBranch.coordinates_verified_at,
            mappedBranch.rating_value,
            mappedBranch.review_count,
            mappedBranch.rating_source,
            mappedBranch.rating_verified_at,
            mappedBranch.price_level,
            mappedBranch.cost_for_two_inr,
            mappedBranch.parking_available,
            mappedBranch.opening_hours ? JSON.stringify(mappedBranch.opening_hours) : null,
            mappedBranch.catalog_source_name,
            mappedBranch.catalog_source_location_id,
            mappedBranch.catalog_source_url,
            mappedBranch.status,
            mappedBranch.publication_policy,
            mappedBranch.editorial_summary,
            mappedBranch.featured,
          ]
        );
        result.branchesCreated++;

      }

      await client.query(
        `UPDATE cafe_branches SET amenities = $1::jsonb, updated_at = now() WHERE id = $2`,
        [JSON.stringify(mappedBranch.amenities), branchId]
      );

      const manualCover = await client.query<{ cover_photo_id: string | null }>(
        `SELECT cover_photo_id FROM cafe_moderation_overrides WHERE cafe_branch_id = $1`,
        [branchId]
      );
      const manualCoverId = manualCover.rows[0]?.cover_photo_id ?? null;
      if (selectedPhotoId && !this.autoApproveDevelopmentPhotos && !manualCoverId) {
        await client.query(
          `UPDATE cafe_photos SET is_primary = FALSE, updated_at = now() WHERE cafe_branch_id = $1`,
          [branchId]
        );
      }

      for (const photo of mappedPhotos) {
        let sourcePhotoId = photo.source_photo_id ?? null;
        const existingPhoto = await client.query<{ id: string; cafe_branch_id: string }>(
          `SELECT id, cafe_branch_id FROM cafe_photos
           WHERE source_name = $1
             AND ((source_photo_id = $2 AND $2 IS NOT NULL)
               OR (source_photo_id IS NULL AND $2 IS NULL AND source_url = $3))
           LIMIT 1`,
          [photo.source_name, sourcePhotoId, photo.source_url]
        );

        const existing = existingPhoto.rows[0];
        if (existing && existing.cafe_branch_id !== branchId) {
          // The legacy global index cannot store the same source photo ID on two
          // branches. Keep the original image/source URL on both branches and
          // leave only the colliding metadata ID null for the second row.
          sourcePhotoId = null;
        }

        if (existing && existing.cafe_branch_id === branchId) {
          // Preserve the photo UUID and any editorial approval on repeat imports.
          await client.query(
            `UPDATE cafe_photos SET
              image_url = $1,
              thumbnail_url = $2,
              source_url = $3,
              attribution_text = $4,
              attribution_url = $5,
              license_text = $6,
              license_url = $7,
              position = $8,
              approval_status = CASE WHEN $9 = 'approved' THEN 'approved' ELSE approval_status END,
              is_usable = CASE WHEN $9 = 'approved' THEN TRUE ELSE is_usable END,
              approved_at = CASE WHEN $9 = 'approved' THEN COALESCE(approved_at, $10) ELSE approved_at END,
              approval_notes = CASE WHEN $9 = 'approved' THEN COALESCE($11, approval_notes) ELSE approval_notes END,
              is_primary = CASE WHEN $9 = 'approved' AND $12 THEN TRUE ELSE is_primary END,
              updated_at = now()
             WHERE id = $13`,
            [
              photo.image_url,
              photo.thumbnail_url,
              photo.source_url,
              photo.attribution_text,
              photo.attribution_url,
              photo.license_text,
              photo.license_url,
              photo.position,
              photo.approval_status,
              photo.approved_at,
              photo.approval_notes,
              photo.is_primary,
              existing.id,
            ]
          );
        } else {
          await client.query(
            `INSERT INTO cafe_photos (
              id, cafe_branch_id, image_url, thumbnail_url, source_name,
              source_photo_id, source_url, attribution_text, attribution_url,
              license_text, license_url, approval_status, is_usable,
              approved_at, approval_notes, position, is_primary, created_at, updated_at
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now(),now())`,
            [
              generateBranchId(),
              branchId,
              photo.image_url,
              photo.thumbnail_url,
              photo.source_name,
              sourcePhotoId,
              photo.source_url,
              photo.attribution_text,
              photo.attribution_url,
              photo.license_text,
              photo.license_url,
              photo.approval_status,
              photo.is_usable,
              photo.approved_at,
              photo.approval_notes,
              photo.position,
              photo.is_primary,
            ]
          );
        }
      }

      if (manualCoverId) {
        await client.query('UPDATE cafe_photos SET is_primary = FALSE, updated_at = now() WHERE cafe_branch_id = $1', [branchId]);
        await client.query('UPDATE cafe_photos SET is_primary = TRUE, updated_at = now() WHERE id = $1 AND cafe_branch_id = $2 AND approval_status = \'approved\' AND is_usable = TRUE', [manualCoverId, branchId]);
      }

      result.photosProcessed += mappedPhotos.length;
      if (ownsTransaction) await client.query('COMMIT');
    } catch (error) {
      if (ownsTransaction) await client.query('ROLLBACK');
      throw error;
    } finally {
      if (ownsTransaction) client.release();
    }
  }
}

export async function runImport(options: ImporterOptions = {}): Promise<ImportResult> {
  const importer = new IndiaRestrosImporter(options);
  return importer.importChennaiCafes();
}

export async function dryRunImport(options: Omit<ImporterOptions, 'dryRun' | 'pool'> = {}): Promise<DryRunResult> {
  const testClient = options.client ?? createIndiaRestrosClient({ timeoutMs: 5000, maxRetries: 1 });
  const importer = new IndiaRestrosImporter({
    ...options,
    client: testClient,
    dryRun: true,
    maxBranches: options.maxBranches ?? 5,
    batchSize: options.batchSize ?? 5,
  });

  const result = await importer.importChennaiCafes();

  let sampleBranch: MappedCafeBranch | null = null;
  let samplePhotos: MappedPhoto[] = [];

  try {
    const list = await testClient.searchRestaurants({
      city: CHENNAI_CITY_SLUG,
      kind: CAFE_KIND,
      limit: 1,
    });
    const firstResult = list.results[0];
    if (firstResult) {
      const detail = await testClient.getRestaurant(firstResult.id);
      sampleBranch = mapRestaurantToBranch(detail);
      samplePhotos = mapPhotos(detail);
    }
  } catch {
    // Ignore sample fetch errors
  }

  return {
    ...result,
    sampleBranch,
    samplePhotos,
  };
}