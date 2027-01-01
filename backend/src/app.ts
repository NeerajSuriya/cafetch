import type { Pool, QueryResultRow } from 'pg';
import Fastify from 'fastify';

import { registerAdminRoutes } from './admin';
import { registerUserRoutes } from './user-auth';
import { getDatabasePool } from './database';

type Database = Pick<Pool, 'query'>;

type ListQuery = {
  page?: unknown;
  pageSize?: unknown;
  city?: unknown;
  area?: unknown;
  q?: unknown;
  search?: unknown;
  minRating?: unknown;
  priceLevel?: unknown;
  maxPriceLevel?: unknown;
  parking?: unknown;
  tags?: unknown;
  openNow?: unknown;
  maxDistanceKm?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  sortBy?: unknown;
  ids?: unknown;
  minLatitude?: unknown;
  maxLatitude?: unknown;
  minLongitude?: unknown;
  maxLongitude?: unknown;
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
  moderation_global_visibility?: string | null;
  moderation_cover_image_url?: string | null;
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
const defaultPageSize = 30;
const sortOptions = ['recommended', 'nearest', 'highest-rated', 'budget-low', 'budget-high'] as const;
type SortOption = (typeof sortOptions)[number];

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
    moderation.global_visibility AS moderation_global_visibility,
    override_photo.image_url AS moderation_cover_image_url,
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
  LEFT JOIN cafe_moderation_overrides moderation ON moderation.cafe_branch_id = cafe_branches.id
  LEFT JOIN cafe_photos override_photo ON override_photo.id = moderation.cover_photo_id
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

function parseOptionalNumber(value: unknown, name: string, minimum: number, maximum: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim() === '') {
    throw new RequestValidationError(`${name} must be a number between ${minimum} and ${maximum}.`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < minimum || parsed > maximum) {
    throw new RequestValidationError(`${name} must be a number between ${minimum} and ${maximum}.`);
  }
  return parsed;
}

function parseTags(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new RequestValidationError('tags must be a comma-separated list.');
  const tags = [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))];
  if (tags.length === 0) throw new RequestValidationError('tags must be a comma-separated list.');
  if (tags.some((tag) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(tag))) {
    throw new RequestValidationError('tags must contain valid tag slugs.');
  }
  return tags;
}

function parseSort(value: unknown): SortOption {
  if (value === undefined) return 'recommended';
  if (typeof value !== 'string' || !(sortOptions as readonly string[]).includes(value)) {
    throw new RequestValidationError(`sortBy must be one of ${sortOptions.join(', ')}.`);
  }
  return value as SortOption;
}

function parseIds(value: unknown): string[] | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') throw new RequestValidationError('ids must be a comma-separated list of café branch ids.');
  const ids = [...new Set(value.split(',').map((id) => id.trim()).filter(Boolean))];
  if (ids.length > 500 || ids.some((id) => !isUuid(id))) {
    throw new RequestValidationError('ids must contain at most 500 valid café branch ids.');
  }
  return ids;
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

function parseBoolean(value: unknown, name: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }

  if (value === 'true') {
    return true;
  }

  if (value === 'false') {
    return false;
  }

  throw new RequestValidationError(`${name} must be true or false.`);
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
    moderation: row.moderation_global_visibility || row.moderation_cover_image_url
      ? { globalVisibility: row.moderation_global_visibility ?? 'visible', coverImageUrl: row.moderation_cover_image_url ?? null }
      : undefined,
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
  return path === '/health' || path.startsWith('/v1/');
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
    let query: string | undefined;
    let minRating: number | undefined;
    let priceLevel: number | undefined;
    let maxPriceLevel: number | undefined;
    let parking: boolean | undefined;
    let tags: string[] | undefined;
    let openNow: boolean | undefined;
    let maxDistanceKm: number | undefined;
    let latitude: number | undefined;
    let longitude: number | undefined;
    let sortBy: SortOption;
    let ids: string[] | undefined;
    let minLatitude: number | undefined;
    let maxLatitude: number | undefined;
    let minLongitude: number | undefined;
    let maxLongitude: number | undefined;

    try {
      page = parsePositiveInteger(request.query.page, 'page', 1);
      pageSize = parsePositiveInteger(request.query.pageSize, 'pageSize', defaultPageSize);
      city = parseOptionalText(request.query.city, 'city');
      area = parseOptionalText(request.query.area, 'area');
      query = parseOptionalText(request.query.q ?? request.query.search, 'q');
      minRating = parseMinimumRating(request.query.minRating);
      priceLevel = parsePriceLevel(request.query.priceLevel);
      maxPriceLevel = parsePriceLevel(request.query.maxPriceLevel);
      parking = parseBoolean(request.query.parking, 'parking');
      tags = parseTags(request.query.tags);
      openNow = parseBoolean(request.query.openNow, 'openNow');
      maxDistanceKm = parseOptionalNumber(request.query.maxDistanceKm, 'maxDistanceKm', 0, 1000);
      latitude = parseOptionalNumber(request.query.latitude, 'latitude', -90, 90);
      longitude = parseOptionalNumber(request.query.longitude, 'longitude', -180, 180);
      sortBy = parseSort(request.query.sortBy);
      ids = parseIds(request.query.ids);
      minLatitude = parseOptionalNumber(request.query.minLatitude, 'minLatitude', -90, 90);
      maxLatitude = parseOptionalNumber(request.query.maxLatitude, 'maxLatitude', -90, 90);
      minLongitude = parseOptionalNumber(request.query.minLongitude, 'minLongitude', -180, 180);
      maxLongitude = parseOptionalNumber(request.query.maxLongitude, 'maxLongitude', -180, 180);
    } catch (error) {
      return requestError(
        reply,
        error instanceof RequestValidationError ? error.message : 'Invalid query parameters.'
      );
    }

    if (pageSize > maxPageSize) {
      return requestError(reply, `pageSize must not exceed ${maxPageSize}.`);
    }
    if ((latitude === undefined) !== (longitude === undefined)) {
      return requestError(reply, 'latitude and longitude must be provided together.');
    }
    if ((maxDistanceKm !== undefined || sortBy === 'nearest') && latitude === undefined) {
      return requestError(reply, 'latitude and longitude are required for distance filtering or sorting.');
    }
    const bounds = [minLatitude, maxLatitude, minLongitude, maxLongitude];
    if (bounds.some((value) => value !== undefined) && bounds.some((value) => value === undefined)) {
      return requestError(reply, 'all four map bounds are required together.');
    }
    if (minLatitude !== undefined && maxLatitude !== undefined && minLatitude > maxLatitude) {
      return requestError(reply, 'minLatitude must not exceed maxLatitude.');
    }
    if (minLongitude !== undefined && maxLongitude !== undefined && minLongitude > maxLongitude) {
      return requestError(reply, 'minLongitude must not exceed maxLongitude.');
    }

    const conditions = ["cafe_branches.status = 'published'", "COALESCE(moderation.global_visibility, 'visible') = 'visible'"];
    const values: Array<string | number | boolean | string[]> = [];

    if (city !== undefined) {
      values.push(city);
      conditions.push(`cafe_branches.city = $${values.length}`);
    }

    if (ids !== undefined) {
      values.push(ids);
      conditions.push(`cafe_branches.id = ANY($${values.length}::uuid[])`);
    }

    if (minLatitude !== undefined && maxLatitude !== undefined && minLongitude !== undefined && maxLongitude !== undefined) {
      values.push(minLatitude, maxLatitude, minLongitude, maxLongitude);
      conditions.push(`cafe_branches.latitude BETWEEN $${values.length - 3} AND $${values.length - 2}`);
      conditions.push(`cafe_branches.longitude BETWEEN $${values.length - 1} AND $${values.length}`);
    }

    if (area !== undefined) {
      values.push(area);
      conditions.push(`cafe_branches.area = $${values.length}`);
    }

    if (query !== undefined) {
      values.push(`%${query}%`);
      conditions.push(`(
        cafes.name ILIKE $${values.length}
        OR cafe_branches.branch_name ILIKE $${values.length}
        OR concat_ws(' · ', cafes.name, cafe_branches.branch_name) ILIKE $${values.length}
        OR cafe_branches.address ILIKE $${values.length}
        OR cafe_branches.area ILIKE $${values.length}
        OR cafe_branches.city ILIKE $${values.length}
      )`);
    }

    if (minRating !== undefined) {
      values.push(minRating);
      conditions.push(`cafe_branches.rating_value >= $${values.length}`);
    }

    if (priceLevel !== undefined) {
      values.push(priceLevel);
      conditions.push(`cafe_branches.price_level = $${values.length}`);
    }

    if (maxPriceLevel !== undefined) {
      values.push(maxPriceLevel);
      conditions.push(`cafe_branches.price_level <= $${values.length}`);
    }

    if (parking !== undefined) {
      values.push(parking);
      conditions.push(`cafe_branches.parking_available = $${values.length}`);
    }

    if (tags !== undefined) {
      values.push(tags);
      conditions.push(`cafe_branches.id IN (
        SELECT cafe_branch_tags.cafe_branch_id
        FROM cafe_branch_tags
        INNER JOIN editorial_tags ON editorial_tags.id = cafe_branch_tags.editorial_tag_id
        WHERE editorial_tags.slug = ANY($${values.length}::text[])
        GROUP BY cafe_branch_tags.cafe_branch_id
        HAVING count(DISTINCT editorial_tags.slug) = ${tags.length}
      )`);
    }

    if (openNow === true) {
      conditions.push(`(
        EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            COALESCE(cafe_branches.opening_hours->'days'->lower(to_char(now() AT TIME ZONE 'Asia/Kolkata', 'FMDay'))->'periods', '[]'::jsonb)
          ) AS period
          WHERE ((period->>'closesNextDay')::boolean = FALSE
            AND (now() AT TIME ZONE 'Asia/Kolkata')::time >= (period->>'opens')::time
            AND (now() AT TIME ZONE 'Asia/Kolkata')::time < (period->>'closes')::time)
             OR ((period->>'closesNextDay')::boolean = TRUE
            AND (now() AT TIME ZONE 'Asia/Kolkata')::time >= (period->>'opens')::time)
        )
        OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(
            COALESCE(cafe_branches.opening_hours->'days'->lower(to_char((now() AT TIME ZONE 'Asia/Kolkata') - interval '1 day', 'FMDay'))->'periods', '[]'::jsonb)
          ) AS period
          WHERE (period->>'closesNextDay')::boolean = TRUE
            AND (now() AT TIME ZONE 'Asia/Kolkata')::time < (period->>'closes')::time
        )
      )`);
    }

    const distanceExpression = latitude !== undefined && longitude !== undefined
      && (maxDistanceKm !== undefined || sortBy === 'nearest')
      ? `(6371 * 2 * asin(sqrt(
          sin(radians(cafe_branches.latitude - $${values.length + 1}) / 2)^2
          + cos(radians($${values.length + 1})) * cos(radians(cafe_branches.latitude))
          * sin(radians(cafe_branches.longitude - $${values.length + 2}) / 2)^2
        )))`
      : null;

    if (distanceExpression && latitude !== undefined && longitude !== undefined) {
      values.push(latitude, longitude);
      if (maxDistanceKm !== undefined) {
        values.push(maxDistanceKm);
        conditions.push(`${distanceExpression} <= $${values.length}`);
      }
    }

    const where = conditions.join(' AND ');
    const offset = (page - 1) * pageSize;

    if (!Number.isSafeInteger(offset)) {
      return requestError(reply, 'page is too large for pageSize.');
    }

    const orderBy = sortBy === 'nearest' && distanceExpression
      ? `${distanceExpression} ASC NULLS LAST, cafe_name ASC, id ASC`
      : sortBy === 'highest-rated'
        ? 'rating_value DESC NULLS LAST, cafe_name ASC, id ASC'
        : sortBy === 'budget-low'
          ? 'price_level ASC NULLS LAST, cafe_name ASC, id ASC'
          : sortBy === 'budget-high'
            ? 'price_level DESC NULLS LAST, cafe_name ASC, id ASC'
            : `md5(id::text || ':' || to_char((now() AT TIME ZONE 'Asia/Kolkata')::date, 'YYYY-MM-DD')) ASC, cafe_name ASC, id ASC`;

    const result = await database().query<ListResultRow>(
      `WITH filtered_cafes AS (
         ${branchSelect} WHERE ${where}
       ), paged_cafes AS (
         SELECT *
         FROM filtered_cafes
         ORDER BY ${orderBy.replaceAll('cafe_branches.', '')}
         LIMIT $${values.length + 1} OFFSET $${values.length + 2}
       )
       SELECT
         (SELECT count(*) FROM filtered_cafes) AS total,
         COALESCE(
           jsonb_agg(to_jsonb(paged_cafes) ORDER BY ${orderBy.replaceAll('cafe_branches.', '')}),
           '[]'::jsonb
         ) AS cafes
       FROM paged_cafes`,
      [...values, pageSize, offset]
    );
    const list = result.rows[0];
    const total = BigInt(list?.total ?? '0');
    const totalPages = (total + BigInt(pageSize) - 1n) / BigInt(pageSize);

    return {
      data: (list?.cafes ?? []).map(toCafeBranch),
      pagination: {
        page,
        pageSize,
        total: total.toString(),
        totalPages: totalPages.toString(),
        hasPrevious: page > 1,
        hasNext: BigInt(page) < totalPages,
      },
    };
  });

  registerUserRoutes(app, database);
  registerAdminRoutes(app, database);

  app.get<{ Params: { id: string } }>('/v1/cafes/:id', async (request, reply) => {
    if (!isUuid(request.params.id)) {
      return reply.code(404).send({ error: { code: 'not_found', message: 'Café not found.' } });
    }

    const branchResult = await database().query<CafeRow>(
      `${branchSelect} WHERE cafe_branches.id = $1 AND cafe_branches.status = 'published' AND COALESCE(moderation.global_visibility, 'visible') = 'visible'`,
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
