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
import { resolveChennaiNeighbourhood } from '../geography';
import type { NeighbourhoodResolution } from '../geography';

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

export interface ImporterOptions {
  client?: IndiaRestrosClientLike;
  pool?: ImportDatabasePool;
  dryRun?: boolean;
  policy?: ImportPolicy;
  /** Required only for public-release imports. */
  licenseApproved?: boolean;
  sourceLocationIds?: ReadonlySet<string>;
  approvedPhotoSelections?: ReadonlyMap<string, string>;
  coordinateVerifications?: ReadonlyMap<string, CoordinateVerification>;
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
const NEIGHBOURHOOD_MIGRATION = '005_neighbourhood_resolution.sql';
const NEIGHBOURHOOD_COLUMNS = [
  'source_locality',
  'neighbourhood_candidate',
  'canonical_neighbourhood',
  'locality_confidence',
  'locality_verification_status',
  'locality_evidence',
  'locality_resolver_version',
  'locality_boundary_dataset_version',
  'locality_verified_at',
  'locality_verification_method',
] as const;

type LocalityShadowFields = {
  candidate: string | null;
  confidence: NeighbourhoodResolution['confidence'];
  status: 'unverified' | 'proposed' | 'source_agreement' | 'ambiguous';
  evidence: readonly string[];
  resolverVersion: string | null;
  boundaryDatasetVersion: string | null;
  verificationMethod: string | null;
};

function getLocalityShadowFields(
  city: string,
  sourceLocality: string | null,
  address: string,
  latitude: number | null,
  longitude: number | null
): LocalityShadowFields {
  const resolution = resolveChennaiNeighbourhood({
    city,
    sourceLocality,
    address,
    latitude,
    longitude,
  });

  if (!resolution) {
    return {
      candidate: null,
      confidence: null,
      status: 'unverified',
      evidence: ['unsupported_city'],
      resolverVersion: null,
      boundaryDatasetVersion: null,
      verificationMethod: null,
    };
  }

  return {
    candidate: resolution.canonicalNeighbourhood,
    confidence: resolution.confidence,
    status:
      resolution.category === 'source_agreement'
        ? 'source_agreement'
        : resolution.category === 'ambiguous'
          ? 'ambiguous'
          : resolution.canonicalNeighbourhood
            ? 'proposed'
            : 'unverified',
    evidence: resolution.evidence,
    resolverVersion: resolution.resolverVersion,
    boundaryDatasetVersion: resolution.boundaryDatasetVersion,
    verificationMethod: resolution.category === 'boundary_candidate' ? 'address_and_boundary_shadow' : 'address_shadow',
  };
}

export class IndiaRestrosImporter {
  private readonly client: IndiaRestrosClientLike;
  private readonly pool: ImportDatabasePool | undefined;
  private readonly dryRun: boolean;
  private readonly policy: ImportPolicy;
  private readonly licenseApproved: boolean;
  private readonly sourceLocationIds: ReadonlySet<string> | undefined;
  private readonly approvedPhotoSelections: ReadonlyMap<string, string>;
  private readonly coordinateVerifications: ReadonlyMap<string, CoordinateVerification>;
  private readonly autoApproveDevelopmentPhotos: boolean;
  private readonly startOffset: number;
  private readonly batchSize: number;
  private readonly maxBranches: number;
  private readonly log: (message: string) => void;

  constructor(options: ImporterOptions = {}) {
    this.client = options.client ?? createIndiaRestrosClient();
    this.pool = options.pool;
    this.dryRun = options.dryRun ?? false;
    this.policy = options.policy ?? (process.env.INDIARESTROS_IMPORT_POLICY as ImportPolicy | undefined) ?? 'public-release';
    if (this.policy !== 'personal-development' && this.policy !== 'public-release') {
      throw new Error(`Unsupported IndiaRestros import policy: ${this.policy}`);
    }
    this.licenseApproved = options.licenseApproved ?? process.env.INDIARESTROS_LICENSE_APPROVED === 'true';
    this.sourceLocationIds = options.sourceLocationIds;
    this.approvedPhotoSelections = options.approvedPhotoSelections ?? new Map();
    this.coordinateVerifications = options.coordinateVerifications ?? new Map();
    this.autoApproveDevelopmentPhotos = (process.env.NODE_ENV ?? 'development') === 'development' && this.policy === 'personal-development';
    this.startOffset = options.startOffset ?? 0;
    if (!Number.isSafeInteger(this.startOffset) || this.startOffset < 0) {
      throw new Error('startOffset must be a non-negative integer.');
    }
    this.batchSize = options.batchSize ?? 50;
    this.maxBranches = options.maxBranches ?? options.sourceLocationIds?.size ?? 50;
    this.log = options.log ?? ((msg) => console.log(`[importer] ${msg}`));
  }

  private async checkNeighbourhoodMigration(): Promise<string | null> {
    if (this.dryRun) return null;
    if (!this.pool) return 'Blocked live IndiaRestros import: a database pool is required.';

    const client = await this.pool.connect();
    try {
      const columns = await client.query<{ count: string }>(
        `SELECT count(*)::text AS count
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'cafe_branches'
           AND column_name = ANY($1::text[])`,
        [NEIGHBOURHOOD_COLUMNS]
      );
      if (Number(columns.rows[0]?.count ?? 0) !== NEIGHBOURHOOD_COLUMNS.length) {
        return `Blocked live IndiaRestros import: migration ${NEIGHBOURHOOD_MIGRATION} is not applied; no database writes were attempted.`;
      }

      const migrationTable = await client.query<{ table_name: string | null }>(
        `SELECT to_regclass('public.schema_migrations')::text AS table_name`
      );
      if (!migrationTable.rows[0]?.table_name) {
        return `Blocked live IndiaRestros import: migration ${NEIGHBOURHOOD_MIGRATION} is not recorded; no database writes were attempted.`;
      }

      const migration = await client.query<{ name: string }>(
        'SELECT name FROM schema_migrations WHERE name = $1',
        [NEIGHBOURHOOD_MIGRATION]
      );
      if (migration.rows.length === 0) {
        return `Blocked live IndiaRestros import: migration ${NEIGHBOURHOOD_MIGRATION} is not recorded; no database writes were attempted.`;
      }

      return null;
    } finally {
      client.release();
    }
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

    if (!this.dryRun) {
      let migrationError: string | null;
      try {
        migrationError = await this.checkNeighbourhoodMigration();
      } catch (error) {
        migrationError = `Blocked live IndiaRestros import: could not verify migration ${NEIGHBOURHOOD_MIGRATION}; no database writes were attempted (${error}).`;
      }
      if (migrationError) {
        this.log(migrationError);
        result.errors.push(migrationError);
        return result;
      }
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

  private async processBranch(
    detail: IndiaRestrosRestaurantDetail,
    result: ImportResult
  ): Promise<void> {
    const rejectionReasons = getCandidateRejectionReasons(detail);
    const coordinateVerification = this.coordinateVerifications.get(detail.id);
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
    const selectedPhotoId = this.approvedPhotoSelections.get(detail.id);
    if (rejectionReasons.length > 0) {
      result.branchesSkipped++;
      result.rejectedBranches.push({ id: detail.id, name: detail.name, reasons: rejectionReasons });
      this.log(`Skipping ${detail.name} (${detail.id}): ${rejectionReasons.join('; ')}`);
      return;
    }
    if (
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
    if (this.sourceLocationIds && !selectedPhotoId && !this.autoApproveDevelopmentPhotos) {
      result.branchesSkipped++;
      result.rejectedBranches.push({
        id: detail.id,
        name: detail.name,
        reasons: ['approved photo selection is required'],
      });
      this.log(`Skipping ${detail.name} (${detail.id}): approved photo selection is required`);
      return;
    }

    const mappedBranch = mapRestaurantToBranch(detail);
    mappedBranch.publication_policy = this.policy;
    if (hasValidCoordinateVerification && coordinateVerification) {
      mappedBranch.latitude = coordinateVerification.latitude;
      mappedBranch.longitude = coordinateVerification.longitude;
      mappedBranch.coordinate_source = coordinateVerification.source;
      mappedBranch.coordinates_verified_at = coordinateVerification.verifiedAt;
    }
    const localityShadow = getLocalityShadowFields(
      mappedBranch.city,
      mappedBranch.area,
      mappedBranch.address,
      mappedBranch.latitude,
      mappedBranch.longitude
    );
    if (localityShadow.candidate || localityShadow.status === 'ambiguous') {
      this.log(
        `LOCALITY SHADOW: ${mappedBranch.cafe_name} source=${mappedBranch.area ?? 'none'} candidate=${localityShadow.candidate ?? 'none'} status=${localityShadow.status}`
      );
    }
    const approvalNotes = this.policy === 'personal-development'
      ? 'Approved for private personal-use development only; public-release rights require a separate review.'
      : 'Approved for public release after documented licensing approval.';
    const mappedPhotos = mapPhotos(detail).map((photo) => {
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

    if (!this.pool) {
      throw new Error('Database pool required for non-dry-run mode');
    }

    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const existingCafe = await client.query<{ id: string }>(
        `SELECT id FROM cafes WHERE id IN (
          SELECT cafe_id FROM cafe_branches WHERE catalog_source_name = 'indiarestros' AND catalog_source_location_id = $1
        )`,
        [detail.id]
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
        [detail.id]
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
            source_locality = $25,
            neighbourhood_candidate = CASE
              WHEN locality_verification_status = 'manually_verified' THEN neighbourhood_candidate
              ELSE $26
            END,
            locality_confidence = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_confidence
              ELSE $27
            END,
            locality_verification_status = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_verification_status
              ELSE $28
            END,
            locality_evidence = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_evidence
              ELSE $29::jsonb
            END,
            locality_resolver_version = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_resolver_version
              ELSE $30
            END,
            locality_boundary_dataset_version = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_boundary_dataset_version
              ELSE $31
            END,
            locality_verification_method = CASE
              WHEN locality_verification_status = 'manually_verified' THEN locality_verification_method
              ELSE $32
            END,
            updated_at = now()
          WHERE id = $33`,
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
            mappedBranch.area,
            localityShadow.candidate,
            localityShadow.confidence,
            localityShadow.status,
            JSON.stringify(localityShadow.evidence),
            localityShadow.resolverVersion,
            localityShadow.boundaryDatasetVersion,
            localityShadow.verificationMethod,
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
            status, publication_policy, editorial_summary, featured,
            source_locality, neighbourhood_candidate, canonical_neighbourhood,
            locality_confidence, locality_verification_status, locality_evidence,
            locality_resolver_version, locality_boundary_dataset_version,
            locality_verified_at, locality_verification_method, created_at, updated_at
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,now(),now())`,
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
            mappedBranch.area,
            localityShadow.candidate,
            null,
            localityShadow.confidence,
            localityShadow.status,
            JSON.stringify(localityShadow.evidence),
            localityShadow.resolverVersion,
            localityShadow.boundaryDatasetVersion,
            null,
            localityShadow.verificationMethod,
          ]
        );
        result.branchesCreated++;

      }

      await client.query(
        `UPDATE cafe_branches SET amenities = $1::jsonb, updated_at = now() WHERE id = $2`,
        [JSON.stringify(mappedBranch.amenities), branchId]
      );

      if (selectedPhotoId && !this.autoApproveDevelopmentPhotos) {
        await client.query(
          `UPDATE cafe_photos SET is_primary = FALSE, updated_at = now() WHERE cafe_branch_id = $1`,
          [branchId]
        );
      }

      for (const photo of mappedPhotos) {
        const sourcePhotoId = photo.source_photo_id ?? null;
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
          throw new Error(
            `Photo ${photo.source_name}/${sourcePhotoId ?? photo.source_url} is already linked to another branch`
          );
        }

        if (existing) {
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

      result.photosProcessed += mappedPhotos.length;
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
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