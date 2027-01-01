import { createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

import { closeDatabasePool, getDatabasePool } from '../database';
import {
  runImport,
  type ImportDatabaseClient,
  type ImportDatabasePool,
  type ImportResult,
  type ManifestImportEntry,
} from './importer';
import { normalizeIdentity, type PhotoFirstManifest, type PhotoFirstManifestEntry } from './manifest';

type ManifestDocument = PhotoFirstManifest;

export type PrivateImportAmbiguity = {
  sourceId: string;
  name: string;
  reasons: string[];
};

export type PrivateImportBatch = {
  batchNumber: number;
  sourceIds: string[];
  entries: ManifestImportEntry[];
};

export type PrivateImportPlan = {
  manifestSha256?: string;
  batchSize: number;
  candidateCount: number;
  photoCount: number;
  skippedExistingCount: number;
  ambiguous: PrivateImportAmbiguity[];
  batches: PrivateImportBatch[];
};

export type PrivateImportCheckpoint = {
  manifestSha256: string;
  batchSize: number;
  batchNumber: number;
  sourceIds: string[];
  importedSourceIds: string[];
  failedSourceIds: string[];
  updatedAt: string;
};

export type PrivateBatchImportResult = {
  executed: boolean;
  plan: PrivateImportPlan;
  checkpoint: PrivateImportCheckpoint | null;
  batchesImported: number;
  result?: ImportResult;
};

type ExistingBranchRow = {
  catalogSourceLocationId: string | null;
  cafeName: string;
  address: string;
  city: string;
};

const CHENNAI_LATITUDE = { min: 12, max: 14 };
const CHENNAI_LONGITUDE = { min: 79, max: 81 };

function isSanePrivateCandidate(entry: PhotoFirstManifestEntry): string[] {
  const reasons: string[] = [];
  const branch = entry.branch;
  if (entry.decision !== 'eligible-for-review' || entry.photoReview !== 'passed') {
    reasons.push('manifest candidate is not technically eligible');
  }
  if (branch.catalog_source_name !== 'indiarestros' || branch.catalog_source_location_id !== entry.sourceId) {
    reasons.push('source identity does not match the manifest branch');
  }
  if (normalizeIdentity(branch.city) !== 'chennai') reasons.push('branch is not in Chennai');
  if (!branch.cafe_name.trim() || !branch.address.trim()) reasons.push('café name or address is empty');
  if (
    !Number.isFinite(branch.latitude) ||
    !Number.isFinite(branch.longitude) ||
    branch.latitude! < CHENNAI_LATITUDE.min ||
    branch.latitude! > CHENNAI_LATITUDE.max ||
    branch.longitude! < CHENNAI_LONGITUDE.min ||
    branch.longitude! > CHENNAI_LONGITUDE.max
  ) {
    reasons.push('coordinates are missing or outside the Chennai sanity bounds');
  }
  if (entry.photos.length === 0) reasons.push('no technically validated photos are preserved');
  return reasons;
}

export function createPrivateImportPlan(
  manifest: ManifestDocument,
  batchSize = 50,
  manifestSha256?: string,
): PrivateImportPlan {
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
    throw new Error('Private import batchSize must be a positive safe integer.');
  }

  const eligible: ManifestImportEntry[] = [];
  const ambiguous: PrivateImportAmbiguity[] = [];
  let skippedExistingCount = 0;

  for (const entry of manifest.candidates) {
    if (entry.reconciliation.existingBranchId !== null) {
      skippedExistingCount++;
      continue;
    }
    const reasons = isSanePrivateCandidate(entry);
    if (reasons.length > 0) {
      ambiguous.push({ sourceId: entry.sourceId, name: entry.branch.cafe_name, reasons });
      continue;
    }
    // Keep the manifest's mapped photo array intact: no cover-only selection or re-encoding.
    eligible.push({ sourceId: entry.sourceId, branch: entry.branch, photos: entry.photos });
  }

  const batches: PrivateImportBatch[] = [];
  for (let index = 0; index < eligible.length; index += batchSize) {
    const entries = eligible.slice(index, index + batchSize);
    batches.push({
      batchNumber: batches.length + 1,
      sourceIds: entries.map((entry) => entry.sourceId),
      entries,
    });
  }

  return {
    manifestSha256,
    batchSize,
    candidateCount: eligible.length,
    photoCount: eligible.reduce((total, entry) => total + entry.photos.length, 0),
    skippedExistingCount,
    ambiguous,
    batches,
  };
}

async function readManifest(path: string): Promise<{ manifest: ManifestDocument; sha256: string }> {
  const bytes = await readFile(path);
  return {
    manifest: JSON.parse(bytes.toString('utf8')) as ManifestDocument,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}

async function readCheckpoint(path: string): Promise<PrivateImportCheckpoint | null> {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as PrivateImportCheckpoint;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function writeCheckpoint(path: string, checkpoint: PrivateImportCheckpoint): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(checkpoint, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
}

async function loadExistingBranches(client: ImportDatabaseClient): Promise<ExistingBranchRow[]> {
  const result = await client.query<ExistingBranchRow>(`
    SELECT
      cafes.name AS "cafeName",
      cafe_branches.address,
      cafe_branches.city,
      cafe_branches.catalog_source_location_id AS "catalogSourceLocationId"
    FROM cafe_branches
    JOIN cafes ON cafes.id = cafe_branches.cafe_id
    WHERE cafe_branches.status <> 'archived'
      AND lower(cafe_branches.city) = 'chennai'
  `);
  return result.rows;
}

function findBatchConflicts(
  entries: ManifestImportEntry[],
  existing: ExistingBranchRow[],
): PrivateImportAmbiguity[] {
  return entries.flatMap((entry) => {
    const name = normalizeIdentity(entry.branch.cafe_name);
    const address = normalizeIdentity(entry.branch.address);
    const conflict = existing.find((row) =>
      row.catalogSourceLocationId === entry.sourceId ||
      (normalizeIdentity(row.city) === 'chennai' &&
        normalizeIdentity(row.cafeName) === name &&
        normalizeIdentity(row.address) === address)
    );
    return conflict
      ? [{
          sourceId: entry.sourceId,
          name: entry.branch.cafe_name,
          reasons: ['live database source ID or normalized café identity/address already exists'],
        }]
      : [];
  });
}

export async function runPrivateImportBatches(options: {
  manifestPath: string;
  checkpointPath: string;
  batchSize?: number;
  execute?: boolean;
  privateUsePermissionConfirmed?: boolean;
  pool?: ImportDatabasePool;
}): Promise<PrivateBatchImportResult> {
  const { manifest, sha256 } = await readManifest(options.manifestPath);
  const plan = createPrivateImportPlan(manifest, options.batchSize ?? 50, sha256);
  const previousCheckpoint = await readCheckpoint(options.checkpointPath);

  if (previousCheckpoint &&
      (previousCheckpoint.manifestSha256 !== sha256 || previousCheckpoint.batchSize !== plan.batchSize)) {
    throw new Error('Import checkpoint does not match the manifest hash or batch size.');
  }
  if (plan.ambiguous.length > 0) {
    return { executed: false, plan, checkpoint: previousCheckpoint, batchesImported: 0 };
  }
  if (!options.execute) {
    return { executed: false, plan, checkpoint: previousCheckpoint, batchesImported: 0 };
  }
  if (!options.privateUsePermissionConfirmed) {
    throw new Error(
      'Private import blocked: confirm IndiaRestros private-use permission and photo rights before executing.'
    );
  }

  const pool: ImportDatabasePool = options.pool ?? (getDatabasePool() as unknown as ImportDatabasePool);
  const imported = new Set(previousCheckpoint?.importedSourceIds ?? []);
  const failed = new Set(previousCheckpoint?.failedSourceIds ?? []);
  let batchesImported = 0;
  let lastResult: ImportResult | undefined;

  for (const batch of plan.batches) {
    if (batch.sourceIds.every((sourceId) => imported.has(sourceId))) continue;
    // Failed batches are safe to retry because the batch transaction was rolled back.
    batch.sourceIds.forEach((sourceId) => failed.delete(sourceId));

    const client = await pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const existing = await loadExistingBranches(client);
      const conflicts = findBatchConflicts(batch.entries, existing);
      if (conflicts.length > 0) {
        throw new Error(`Batch ${batch.batchNumber} has live database conflicts: ${conflicts.map((entry) => entry.sourceId).join(', ')}`);
      }

      lastResult = await runImport({
        pool,
        transactionClient: client,
        manifestEntries: batch.entries,
        sourceLocationIds: new Set(batch.sourceIds),
        policy: 'personal-development',
        approveAllPhotos: true,
        maxBranches: batch.entries.length,
        batchSize: batch.entries.length,
        log: () => {},
      });
      if (lastResult.errors.length > 0 || lastResult.branchesSkipped > 0) {
        throw new Error(`Batch ${batch.batchNumber} importer rejected one or more entries.`);
      }
      await client.query('COMMIT');
      committed = true;
      batch.sourceIds.forEach((sourceId) => imported.add(sourceId));
      batchesImported++;
      await writeCheckpoint(options.checkpointPath, {
        manifestSha256: sha256,
        batchSize: plan.batchSize,
        batchNumber: batch.batchNumber,
        sourceIds: batch.sourceIds,
        importedSourceIds: [...imported],
        failedSourceIds: [...failed],
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      if (!committed) {
        await client.query('ROLLBACK');
        batch.sourceIds.forEach((sourceId) => failed.add(sourceId));
        await writeCheckpoint(options.checkpointPath, {
          manifestSha256: sha256,
          batchSize: plan.batchSize,
          batchNumber: batch.batchNumber,
          sourceIds: batch.sourceIds,
          importedSourceIds: [...imported],
          failedSourceIds: [...failed],
          updatedAt: new Date().toISOString(),
        });
      }
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    executed: true,
    plan,
    checkpoint: await readCheckpoint(options.checkpointPath),
    batchesImported,
    result: lastResult,
  };
}

export async function runPrivateImportCli(): Promise<void> {
  const manifestPath = process.env.PRIVATE_IMPORT_MANIFEST_PATH;
  const checkpointPath = process.env.PRIVATE_IMPORT_CHECKPOINT_PATH;
  if (!manifestPath || !checkpointPath) {
    throw new Error('Set PRIVATE_IMPORT_MANIFEST_PATH and PRIVATE_IMPORT_CHECKPOINT_PATH.');
  }

  const execute = process.env.INDIARESTROS_IMPORT_EXECUTE === 'true';
  const result = await runPrivateImportBatches({
    manifestPath,
    checkpointPath,
    batchSize: Number.parseInt(process.env.INDIARESTROS_IMPORT_BATCH_SIZE ?? '50', 10),
    execute,
    privateUsePermissionConfirmed: process.env.INDIARESTROS_PRIVATE_USE_PERMISSION_CONFIRMED === 'true',
  });
  console.log(JSON.stringify({
    executed: result.executed,
    candidateCount: result.plan.candidateCount,
    photoCount: result.plan.photoCount,
    skippedExistingCount: result.plan.skippedExistingCount,
    ambiguous: result.plan.ambiguous,
    batches: result.plan.batches.map(({ batchNumber, sourceIds }) => ({ batchNumber, count: sourceIds.length })),
    batchesImported: result.batchesImported,
    checkpoint: result.checkpoint,
  }, null, 2));
}

if (process.argv[1]?.endsWith('/batch-importer.ts')) {
  void runPrivateImportCli()
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (process.env.INDIARESTROS_IMPORT_EXECUTE !== 'true') return;
      await closeDatabasePool();
    });
}
