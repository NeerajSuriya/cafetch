import { readFile } from 'node:fs/promises';
import type { Pool } from 'pg';

import { closeDatabasePool, getDatabasePool } from '../database';
import {
  runImport,
  type CoordinateVerification,
} from './importer';

type ReviewEntry = {
  sourceId: string;
  decision: string;
  selectedPhoto?: { source_photo_id?: string | null } | null;
};

type ReviewManifest = {
  entries: ReviewEntry[];
};

type CoordinateReview = CoordinateVerification & {
  sourceId: string;
  verified: boolean;
};

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf8')) as T;
}

async function unpublishPlaceholderBranches(pool: Pool): Promise<string[]> {
  const candidates = await pool.query<{ id: string }>(`
    SELECT cafe_branches.id
    FROM cafe_branches
    JOIN cafe_photos ON cafe_photos.cafe_branch_id = cafe_branches.id
    WHERE cafe_branches.status = 'published'
    GROUP BY cafe_branches.id
    HAVING count(cafe_photos.id) > 0
      AND bool_and(
        cafe_photos.source_name = 'cafetch'
        AND cafe_photos.image_url LIKE 'data:image/svg+xml;base64,%'
      )
  `);
  const ids = candidates.rows.map((row) => row.id);
  if (ids.length === 0) return ids;

  await pool.query(
    `UPDATE cafe_branches
     SET status = 'draft', updated_at = now()
     WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  return ids;
}

async function main() {
  const reviewPath = process.env.PHOTO_REVIEW_PATH ?? '/tmp/cafetch-chennai-photo-review.json';
  const coordinatePath = process.env.COORDINATE_VERIFICATION_PATH ?? '/tmp/cafetch-coordinate-verification/venue-results.json';
  const review = await readJson<ReviewManifest>(reviewPath);
  const coordinates = await readJson<CoordinateReview[]>(coordinatePath);
  const verifiedCoordinates = new Map(
    coordinates
      .filter((entry) => entry.verified && entry.scope === 'venue')
      .map((entry) => [entry.sourceId, entry])
  );
  const shortlisted = review.entries.filter(
    (entry) => entry.decision === 'review-pass' && entry.selectedPhoto?.source_photo_id
  );
  const eligible = shortlisted;

  if (eligible.length === 0) {
    console.log(JSON.stringify({
      imported: false,
      reason: 'No shortlisted café has a reviewed photo selection.',
      shortlisted: 0,
      eligible: 0,
    }, null, 2));
    return;
  }

  const sourceLocationIds = new Set(eligible.map((entry) => entry.sourceId));
  const approvedPhotoSelections = new Map(
    eligible.map((entry) => [entry.sourceId, entry.selectedPhoto!.source_photo_id!])
  );
  const coordinateVerifications = new Map<string, CoordinateVerification>(
    eligible.flatMap((entry) => {
      const verification = verifiedCoordinates.get(entry.sourceId);
      return verification ? [[entry.sourceId, verification] as [string, CoordinateVerification]] : [];
    })
  );
  const pool = getDatabasePool();

  try {
    const result = await runImport({
      pool,
      policy: 'personal-development',
      sourceLocationIds,
      approvedPhotoSelections,
      coordinateVerifications,
      maxBranches: eligible.length,
      batchSize: 50,
    });

    if (result.errors.length > 0 || result.branchesSkipped > 0) {
      console.log(JSON.stringify({ imported: false, result }, null, 2));
      return;
    }

    const published = await pool.query<{ count: string }>(
      `SELECT count(*)::text AS count
       FROM cafe_branches
       WHERE status = 'published'
         AND catalog_source_name = 'indiarestros'
         AND catalog_source_location_id = ANY($1::text[])`,
      [[...sourceLocationIds]]
    );
    if (published.rows[0]?.count !== String(eligible.length)) {
      throw new Error('Import completed without all eligible branches becoming published.');
    }

    const unpublishedPlaceholderIds = await unpublishPlaceholderBranches(pool);
    console.log(JSON.stringify({
      imported: true,
      result,
      publishedIndiaRestros: Number(published.rows[0]?.count ?? 0),
      unpublishedPlaceholderIds,
    }, null, 2));
  } finally {
    await closeDatabasePool();
  }
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
