import { writeFile } from 'node:fs/promises';

import { closeDatabasePool, getDatabasePool } from '../database';
import { IndiaRestrosClient } from './client';
import {
  buildPhotoFirstManifest,
  type ExistingBranchForReconciliation,
} from './manifest';

const outputPath = process.env.PHOTO_FIRST_MANIFEST_PATH ?? '/tmp/cafetch-chennai-photo-first-manifest.json';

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

async function main() {
  const client = new IndiaRestrosClient({ maxRetries: 2 });
  const [list, existing] = await Promise.all([
    client.searchRestaurants({ city: 'chennai', kind: 'cafe', limit: 50, offset: 0 }),
    loadExistingBranches(),
  ]);
  const details = [];

  for (const hit of list.results.slice(0, 50)) {
    try {
      details.push(await client.getRestaurant(hit.id));
    } catch (error) {
      console.error(`Failed to fetch ${hit.name} (${hit.id}): ${String(error)}`);
    }
  }

  const manifest = buildPhotoFirstManifest(details, existing, 50);
  await writeFile(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  console.log(JSON.stringify({
    outputPath,
    searchReturned: list.results.length,
    detailFetched: details.length,
    existingBranches: existing.length,
    deduplicated: manifest.deduplicatedCount,
    photoCandidates: manifest.candidates.length,
    rejected: manifest.rejected.length,
    photoReviewRequired: manifest.candidates.length,
  }, null, 2));
}

void main().catch((error) => {
  console.error(`Manifest generation failed: ${String(error)}`);
  process.exitCode = 1;
}).finally(closeDatabasePool);
