import type { Pool, QueryResultRow } from 'pg';
import Fastify from 'fastify';

import { registerAdminRoutes } from './admin';
import { getDatabasePool } from './database';

type Database = Pick<Pool, 'query'>;

type ListQuery = {
  page?: unknown;
  pageSize?: unknown;
  city?: unknown;
  area?: unknown;
  minRating?: unknown;
  priceLevel?: unknown;
  parking?: unknown;
};

type PhotoSummary = {
  imageUrl: string;
  thumbnailUrl: string | null;
};

type CafeRow = QueryResultRow & {
  id: string;
  cafe_id: string;
  cafe_name: string;
  branch_name: string | null;
  address: string;
  area: string | null;
  city: string;
  latitude: string | number | null;
  longitude: string | number | null;
  rating_value: string | number | null;
  review_count: number | null;
  price_level: number | null;
  cost_for_two_inr: number | null;
  parking_available: boolean | null;
  opening_hours: unknown;
  amenities: unknown;
  editorial_summary: string | null;
  featured: boolean;
  primary_photo?: PhotoSummary | null;
  photos?: PhotoSummary[] | null;
  editorial_tags?: TagRow[] | null;
};

type PhotoRow = QueryResultRow & {
  id: string;
  image_url: string;
  thumbnail_url: string | null;
  source_name: string;
  source_url: string;
  attribution_text: string | null;
  attribution_url: string | null;
  license_text: string | null;
  license_url: string | null;
  position: number;
  is_primary: boolean;
};

type TagRow = QueryResultRow & {
  id: string;
  slug: string;
  label: string;
};

type ListResultRow = QueryResultRow & {
  total: string;
  cafes: CafeRow[];
};

class RequestValidationError extends Error {}

const maxPageSize = 100;

const branchSelect = `
  SELECT
    cafe_branches.id,
    cafes.id AS cafe_id,
    cafes.name AS cafe_name,
    cafe_branches.branch_name,
    cafe_branches.address,
    cafe_branches.area,
    cafe_branches.city,
    cafe_branches.latitude,
    cafe_branches.longitude,
    cafe_branches.rating_value,
    cafe_branches.review_count,
    cafe_branches.price_level,
    cafe_branches.cost_for_two_inr,
    cafe_branches.parking_available,
    cafe_branches.opening_hours,
    cafe_branches.amenities,
    cafe_branches.editorial_summary,
    cafe_branches.featured,
    (
      SELECT jsonb_build_object(
        'imageUrl', cafe_photos.image_url,
        'thumbnailUrl', cafe_photos.thumbnail_url
      )
      FROM cafe_photos
      WHERE cafe_photos.cafe_branch_id = cafe_branches.id
        AND cafe_photos.approval_status = 'approved'
        AND cafe_photos.is_usable = TRUE
      ORDER BY cafe_photos.is_primary DESC, cafe_photos.position ASC, cafe_photos.id ASC
      LIMIT 1
    ) AS primary_photo,
    (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'imageUrl', cafe_photos.image_url,
            'thumbnailUrl', cafe_photos.thumbnail_url
          ) ORDER BY cafe_photos.is_primary DESC, cafe_photos.position ASC, cafe_photos.id ASC
        ),
        '[]'::jsonb
      )
      FROM cafe_photos
      WHERE cafe_photos.cafe_branch_id = cafe_branches.id
        AND cafe_photos.approval_status = 'approved'
        AND cafe_photos.is_usable = TRUE
    ) AS photos,
    (
      SELECT COALESCE(
        jsonb_agg(
          jsonb_build_object(
            'id', editorial_tags.id,
            'slug', editorial_tags.slug,
            'label', editorial_tags.label
          ) ORDER BY editorial_tags.label ASC, editorial_tags.id ASC
        ),
        '[]'::jsonb
      )
      FROM cafe_branch_tags
      INNER JOIN editorial_tags ON editorial_tags.id = cafe_branch_tags.editorial_tag_id
      WHERE cafe_branch_tags.cafe_branch_id = cafe_branches.id
    ) AS editorial_tags
  FROM cafe_branches
  INNER JOIN cafes ON cafes.id = cafe_branches.cafe_id
`;

function parseOptionalText(value: unknown, name: string): string | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string' || value.trim() === '') {
    throw new RequestValidationError(`${name} must be a non-empty string.`);
  }

  return value;
}

function parsePositiveInteger(value: unknown, name: string, defaultValue: number): number {
  if (value === undefined) {
    return defaultValue;
  }

  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new RequestValidationError(`${name} must be a positive integer.`);
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new RequestValidationError(`${name} must be a positive integer.`);
  }

  return parsed;
}

function parseMinimumRating(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string' || value.trim() === '') {
    throw new RequestValidationError('minRating must be a number between 0 and 5.');
  }

  const parsed = Number(value);

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 5) {
    throw new RequestValidationError('minRating must be a number between 0 and 5.');
  }

  return parsed;
}

function parsePriceLevel(value: unknown): number | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (typeof value !== 'string' || !/^\d+$/.test(value)) {
    throw new RequestValidationError('priceLevel must be an integer between 1 and 4.');
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > 4) {
    throw new RequestValidationError('priceLevel must be an integer between 1 and 4.');
  }

  return parsed;
}

function parseParking(value: unknown): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  throw new RequestValidationError('parking must be true or false.');
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function toNumberOrNull(value: string | number | null): number | null {
  return value === null ? null : Number(value);
}

function toCafeBranch(row: CafeRow) {
  return {
    id: row.id,
    cafe: {
      id: row.cafe_id,
      name: row.cafe_name,
    },
    branchName: row.branch_name,
    address: row.address,
    area: row.area,
    city: row.city,
    latitude: toNumberOrNull(row.latitude),
    longitude: toNumberOrNull(row.longitude),
    ratingValue: toNumberOrNull(row.rating_value),
    reviewCount: row.review_count,
    priceLevel: row.price_level,
    costForTwoInr: row.cost_for_two_inr,
    parkingAvailable: row.parking_available,
    openingHours: row.opening_hours,
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    editorialSummary: row.editorial_summary,
    featured: row.featured,
    primaryPhoto: row.primary_photo ?? null,
    photos: Array.isArray(row.photos) ? row.photos : [],
    tags: row.editorial_tags ?? [],
  };
}

function requestError(reply: { code: (statusCode: number) => { send: (payload: unknown) => unknown } }, message: string) {
  return reply.code(400).send({
    error: {
      code: 'invalid_request',
      message,
    },
  });
}

function isPublicApiPath(path: string): boolean {
  return path === '/health' || path === '/v1/cafes' || path.startsWith('/v1/cafes/');
}

export function buildApp(options: { database?: Database; logger?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? true });
  const database = () => options.database ?? getDatabasePool();

  app.addHook('onSend', async (request, reply, payload) => {
    const path = request.url.split('?')[0] ?? request.url;
    if (isPublicApiPath(path)) {
      reply.header('Access-Control-Allow-Origin', '*');
    }
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    app.log.error({ err: error, method: request.method, url: request.url }, 'Backend API request failed');
    return reply.code(500).send({
      error: {
        code: 'internal_error',
        message: 'Internal server error.',
      },
    });
  });

  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/health/database', async (_request, reply) => {
    try {
      await database().query('SELECT 1');
      return { status: 'ok' };
    } catch (error) {
      app.log.error({ err: error, route: '/health/database' }, 'Database health check failed');
      return reply.code(503).send({ status: 'unavailable' });
    }
  });

  app.get<{ Querystring: ListQuery }>('/v1/cafes', async (request, reply) => {
    let page: number;
    let pageSize: number;
    let city: string | undefined;
    let area: string | undefined;
    let minRating: number | undefined;
    let priceLevel: number | undefined;
    let parking: boolean | undefined;

    try {
      page = parsePositiveInteger(request.query.page, 'page', 1);
      pageSize = parsePositiveInteger(request.query.pageSize, 'pageSize', 20);
      city = parseOptionalText(request.query.city, 'city');
      area = parseOptionalText(request.query.area, 'area');
      minRating = parseMinimumRating(request.query.minRating);
      priceLevel = parsePriceLevel(request.query.priceLevel);
      parking = parseParking(request.query.parking);
    } catch (error) {
      return requestError(
        reply,
        error instanceof RequestValidationError ? error.message : 'Invalid query parameters.'
      );
    }

    if (pageSize > maxPageSize) {
      return requestError(reply, `pageSize must not exceed ${maxPageSize}.`);
    }

    const conditions = ["cafe_branches.status = 'published'"];
    const values: Array<string | number | boolean> = [];

    if (city !== undefined) {
      values.push(city);
      conditions.push(`cafe_branches.city = $${values.length}`);
    }

    if (area !== undefined) {
      values.push(area);
      conditions.push(`cafe_branches.area = $${values.length}`);
    }

    if (minRating !== undefined) {
      values.push(minRating);
      conditions.push(`cafe_branches.rating_value >= $${values.length}`);
    }

    if (priceLevel !== undefined) {
      values.push(priceLevel);
      conditions.push(`cafe_branches.price_level = $${values.length}`);
    }

    if (parking !== undefined) {
      values.push(parking);
      conditions.push(`cafe_branches.parking_available = $${values.length}`);
    }

    const where = conditions.join(' AND ');
    const offset = (page - 1) * pageSize;

    if (!Number.isSafeInteger(offset)) {
      return requestError(reply, 'page is too large for pageSize.');
    }

    const result = await database().query<ListResultRow>(
      `WITH filtered_cafes AS (
         ${branchSelect} WHERE ${where}
       ), paged_cafes AS (
         SELECT *
         FROM filtered_cafes
         ORDER BY featured DESC, cafe_name ASC, id ASC
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}
       )
       SELECT
         (SELECT count(*) FROM filtered_cafes) AS total,
         COALESCE(
           jsonb_agg(to_jsonb(paged_cafes) ORDER BY featured DESC, cafe_name ASC, id ASC),
           '[]'::jsonb
         ) AS cafes
       FROM paged_cafes`,
      [...values, pageSize, offset]
    );
    const list = result.rows[0];
    const total = BigInt(list?.total ?? '0');

    return {
      data: (list?.cafes ?? []).map(toCafeBranch),
      pagination: {
        page,
        pageSize,
        total: total.toString(),
        totalPages: ((total + BigInt(pageSize) - 1n) / BigInt(pageSize)).toString(),
      },
    };
  });

  registerAdminRoutes(app, database);

  app.get<{ Params: { id: string } }>('/v1/cafes/:id', async (request, reply) => {
    if (!isUuid(request.params.id)) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Café not found.' } });
    }

    const branchResult = await database().query<CafeRow>(
      `${branchSelect} WHERE cafe_branches.id = $1 AND cafe_branches.status = 'published'`,
      [request.params.id]
    );
    const branch = branchResult.rows[0];

    if (!branch) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Café not found.' } });
    }

    const [photosResult, tagsResult] = await Promise.all([
      database().query<PhotoRow>(
        `SELECT id, image_url, thumbnail_url, source_name, source_url, attribution_text, attribution_url, license_text, license_url, position, is_primary
         FROM cafe_photos
         WHERE cafe_branch_id = $1
           AND approval_status = 'approved'
           AND is_usable = TRUE
         ORDER BY is_primary DESC, position ASC, id ASC`,
        [branch.id]
      ),
      database().query<TagRow>(
        `SELECT editorial_tags.id, editorial_tags.slug, editorial_tags.label
         FROM cafe_branch_tags
         INNER JOIN editorial_tags ON editorial_tags.id = cafe_branch_tags.editorial_tag_id
         WHERE cafe_branch_tags.cafe_branch_id = $1
         ORDER BY editorial_tags.label ASC, editorial_tags.id ASC`,
        [branch.id]
      ),
    ]);

    return {
      data: {
        ...toCafeBranch(branch),
        photos: photosResult.rows.map((photo) => ({
          id: photo.id,
          imageUrl: photo.image_url,
          thumbnailUrl: photo.thumbnail_url,
          sourceName: photo.source_name,
          sourceUrl: photo.source_url,
          attributionText: photo.attribution_text,
          attributionUrl: photo.attribution_url,
          licenseText: photo.license_text,
          licenseUrl: photo.license_url,
          position: photo.position,
          isPrimary: photo.is_primary,
        })),
        tags: tagsResult.rows.map((tag) => ({
          id: tag.id,
          slug: tag.slug,
          label: tag.label,
        })),
      },
    };
  });

  return app;
}
