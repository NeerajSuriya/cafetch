import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, QueryResultRow } from 'pg';

const scrypt = promisify(scryptCallback);
type Database = Pick<Pool, 'query'>;
type RequestWithSession = FastifyRequest & { adminSession?: Session };
type Session = { username: string; csrfToken: string; tokenHash: string };
type AdminConfig = { username: string; passwordHash: string; sessionHours: number; secureCookie: boolean };

type PhotoDecision = {
  decision: 'approve' | 'reject' | 'pending';
  category?: 'interior' | 'exterior' | 'seating' | 'food' | 'drinks' | 'other';
  permission?: 'personal-development' | 'public-release' | 'denied' | 'unverified';
  evidence?: string;
  notes?: string;
};

type Body = Record<string, unknown>;
type Row = QueryResultRow & Record<string, unknown>;

const cookieName = 'cafetch_admin_session';
const allowedCategories = new Set(['interior', 'exterior', 'seating', 'food', 'drinks', 'other']);
const allowedPermissions = new Set(['personal-development', 'public-release', 'denied', 'unverified']);
const allowedMoods = new Set(['cozy', 'aesthetic', 'work-friendly', 'date-spot', 'outdoor']);
const writeMethods = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

function error(reply: FastifyReply, statusCode: number, message: string) {
  return reply.code(statusCode).send({ error: { code: 'admin_request_failed', message } });
}

function config(): AdminConfig {
  const username = process.env.ADMIN_USERNAME?.trim();
  const passwordHash = process.env.ADMIN_PASSWORD_HASH?.trim();
  if (!username || !passwordHash) throw new Error('Admin credentials are not configured.');
  const sessionHours = Number(process.env.ADMIN_SESSION_TTL_HOURS ?? '12');
  if (!Number.isInteger(sessionHours) || sessionHours < 1 || sessionHours > 168) {
    throw new Error('ADMIN_SESSION_TTL_HOURS must be between 1 and 168.');
  }
  if (process.env.NODE_ENV === 'production' && process.env.ADMIN_COOKIE_SECURE !== 'true') {
    throw new Error('ADMIN_COOKIE_SECURE=true is required in production.');
  }
  return { username, passwordHash, sessionHours, secureCookie: process.env.ADMIN_COOKIE_SECURE === 'true' };
}

function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

async function verifyPassword(password: string, encoded: string) {
  try {
    const [algorithm, salt, expected] = encoded.split('$');
    if (algorithm !== 'scrypt' || !salt || !expected || !/^[0-9a-f]+$/i.test(expected)) return false;
    const derived = (await scrypt(password, Buffer.from(salt, 'base64url'), 32)) as Buffer;
    const target = Buffer.from(expected, 'hex');
    return target.length === derived.length && timingSafeEqual(target, derived);
  } catch {
    return false;
  }
}

export async function hashAdminPassword(password: string) {
  if (password.length < 12) throw new Error('Admin passwords must contain at least 12 characters.');
  const salt = randomBytes(16).toString('base64url');
  const derived = (await scrypt(password, Buffer.from(salt, 'base64url'), 32)) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}

function token() {
  return randomBytes(32).toString('base64url');
}

function cookies(header: string | undefined) {
  return Object.fromEntries((header ?? '').split(';').flatMap((part) => {
    const index = part.indexOf('=');
    if (index < 0) return [];
    try { return [[part.slice(0, index).trim(), decodeURIComponent(part.slice(index + 1).trim())]]; } catch { return []; }
  }));
}

function setSessionCookie(reply: FastifyReply, value: string, secure: boolean, maxAge: number) {
  reply.header('Set-Cookie', `${cookieName}=${encodeURIComponent(value)}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`);
}

function clearSessionCookie(reply: FastifyReply, secure: boolean) {
  setSessionCookie(reply, '', secure, 0);
}

function body(request: FastifyRequest): Body {
  return (request.body && typeof request.body === 'object' && !Array.isArray(request.body)) ? request.body as Body : {};
}

function text(value: unknown, field: string, required = false): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== 'string' || value.trim() === '' || value.length > 20000) throw new Error(`${field} must be a non-empty string.`);
  return value.trim();
}

function uuid(value: unknown, field: string) {
  const result = text(value, field, true) as string;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)) throw new Error(`${field} must be a UUID.`);
  return result;
}

function optionalNumber(value: unknown, field: string, min: number, max: number) {
  if (value === undefined || value === null || value === '') return null;
  const result = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(result) || result < min || result > max) throw new Error(`${field} is out of range.`);
  return result;
}

function optionalInteger(value: unknown, field: string, min: number, max: number) {
  const result = optionalNumber(value, field, min, max);
  if (result !== null && !Number.isInteger(result)) throw new Error(`${field} must be an integer.`);
  return result;
}

function optionalBoolean(value: unknown, field: string) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') throw new Error(`${field} must be boolean or null.`);
  return value;
}

function optionalUrl(value: unknown, field: string) {
  const result = text(value, field);
  if (result === undefined) return null;
  try {
    const parsed = new URL(result);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error();
    if (parsed.username || parsed.password) throw new Error();
  } catch {
    throw new Error(`${field} must be an http(s) URL without credentials.`);
  }
  return result;
}

function jsonObject(value: unknown, field: string) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error(`${field} must be an object.`);
  return value;
}

async function audit(db: Database, actor: string, action: string, entityType: string, entityId: string | null, details: unknown = {}) {
  await db.query(
    `INSERT INTO admin_audit_logs (actor, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [actor, action, entityType, entityId, JSON.stringify(details)]
  );
}

async function sessionFor(request: FastifyRequest, db: Database): Promise<Session | null> {
  const raw = cookies(request.headers.cookie).cafetch_admin_session;
  if (!raw) return null;
  const result = await db.query<Row>(
    `SELECT username, csrf_token
     FROM admin_sessions
     WHERE token_hash = $1 AND expires_at > now()`,
    [hashToken(raw)]
  );
  const row = result.rows[0];
  return row ? { username: String(row.username), csrfToken: String(row.csrf_token), tokenHash: hashToken(raw) } : null;
}

function sameOrigin(request: FastifyRequest) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === request.headers.host;
  } catch {
    return false;
  }
}

async function requireAdmin(request: RequestWithSession, reply: FastifyReply, db: Database) {
  const session = await sessionFor(request, db);
  if (!session) {
    error(reply, 401, 'Admin authentication required.');
    return null;
  }
  if (writeMethods.has(request.method)) {
    if (!sameOrigin(request) || request.headers['x-csrf-token'] !== session.csrfToken) {
      error(reply, 403, 'Invalid CSRF token or request origin.');
      return null;
    }
  }
  request.adminSession = session;
  return session;
}

function adminHtml() {
  const candidates = [join(process.cwd(), 'src', 'admin.html'), join(process.cwd(), 'dist', 'admin.html')];
  const path = candidates.find((candidate) => existsSync(candidate));
  return path ? readFileSync(path, 'utf8') : '<!doctype html><title>Admin unavailable</title><p>Admin dashboard assets are missing.</p>';
}

function sendAdminHtml(reply: FastifyReply) {
  return reply
    .type('text/html; charset=utf-8')
    .header('Cache-Control', 'no-store')
    .header('Content-Security-Policy', "default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
    .header('X-Content-Type-Options', 'nosniff')
    .header('Referrer-Policy', 'no-referrer')
    .send(adminHtml());
}

function parseDecision(input: Body): PhotoDecision {
  const decision = text(input.decision, 'decision', true);
  if (decision !== 'approve' && decision !== 'reject' && decision !== 'pending') throw new Error('decision must be approve, reject, or pending.');
  const category = input.category === undefined ? undefined : text(input.category, 'category', true);
  if (category !== undefined && !allowedCategories.has(category)) throw new Error('Unsupported photo category.');
  const permission = input.permission === undefined ? undefined : text(input.permission, 'permission', true);
  if (permission !== undefined && !allowedPermissions.has(permission)) throw new Error('Unsupported usage permission.');
  const evidence = text(input.evidence, 'evidence');
  const notes = text(input.notes, 'notes');
  if (decision !== 'pending' && (!notes || (!evidence && permission !== 'denied'))) {
    throw new Error('A review note and usage-permission evidence are required before a final decision.');
  }
  if (decision === 'approve' && permission !== 'personal-development' && permission !== 'public-release') {
    throw new Error('Approval requires personal-development or public-release permission evidence.');
  }
  return { decision, category: category as PhotoDecision['category'], permission: permission as PhotoDecision['permission'], evidence, notes };
}

async function reviewPhoto(db: Database, photoId: string, review: PhotoDecision, actor: string) {
  const approved = review.decision === 'approve';
  const rejected = review.decision === 'reject';
  const result = await db.query<Row>(
    `UPDATE cafe_photos
     SET approval_status = $2,
         is_usable = $3,
         approved_at = CASE WHEN $3 THEN now() ELSE NULL END,
         approval_notes = $4,
         photo_category = COALESCE($5, photo_category),
         usage_permission_status = COALESCE($6, usage_permission_status),
         usage_permission_evidence = $7,
         reviewed_by = $8,
         reviewed_at = now(),
         is_primary = CASE WHEN $3 THEN is_primary ELSE FALSE END,
         updated_at = now()
     WHERE id = $1
     RETURNING id, cafe_branch_id`,
    [photoId, approved ? 'approved' : rejected ? 'rejected' : 'pending', approved, review.notes ?? null, review.category ?? null, review.permission ?? null, review.evidence ?? null, actor]
  );
  if (!result.rows[0]) throw new Error('Photo not found.');
  await audit(db, actor, `photo.${review.decision}`, 'photo', photoId, review);
  return result.rows[0];
}

function branchInput(input: Body, required: boolean) {
  return {
    name: text(input.name, 'name', required),
    branchName: text(input.branchName, 'branchName'),
    address: text(input.address, 'address', required),
    area: text(input.area, 'area'),
    city: text(input.city, 'city', required),
    latitude: optionalNumber(input.latitude, 'latitude', -90, 90),
    longitude: optionalNumber(input.longitude, 'longitude', -180, 180),
    coordinateSource: text(input.coordinateSource, 'coordinateSource'),
    ratingValue: optionalNumber(input.ratingValue, 'ratingValue', 0, 5),
    ratingSource: text(input.ratingSource, 'ratingSource'),
    reviewCount: optionalInteger(input.reviewCount, 'reviewCount', 0, Number.MAX_SAFE_INTEGER),
    priceLevel: optionalInteger(input.priceLevel, 'priceLevel', 1, 4),
    costForTwoInr: optionalInteger(input.costForTwoInr, 'costForTwoInr', 0, Number.MAX_SAFE_INTEGER),
    parkingAvailable: optionalBoolean(input.parkingAvailable, 'parkingAvailable'),
    openingHours: jsonObject(input.openingHours, 'openingHours'),
    editorialSummary: text(input.editorialSummary, 'editorialSummary'),
    featured: input.featured === undefined ? false : input.featured === true,
  };
}

export function registerAdminRoutes(app: FastifyInstance, databaseOrFactory: Database | (() => Database)) {
  const database = new Proxy({} as Database, {
    get: (_target, property: string | symbol) => {
      const source = typeof databaseOrFactory === 'function' ? databaseOrFactory() : databaseOrFactory;
      const value = source[property as keyof Database];
      return typeof value === 'function' ? value.bind(source) : value;
    },
  });

  app.get('/admin', async (_request, reply) => sendAdminHtml(reply));
  app.get('/admin/', async (_request, reply) => sendAdminHtml(reply));

  app.post<{ Body: Body }>('/admin/api/login', async (request, reply) => {
    let settings: AdminConfig;
    try { settings = config(); } catch { return error(reply, 503, 'Admin authentication is not configured.'); }
    const input = body(request);
    const username = text(input.username, 'username', true);
    const password = typeof input.password === 'string' ? input.password : '';
    const passwordOk = await verifyPassword(password, settings.passwordHash);
    if (username !== settings.username || !passwordOk) {
      return error(reply, 401, 'Invalid admin credentials.');
    }
    const rawToken = token();
    const csrfToken = token();
    const expires = new Date(Date.now() + settings.sessionHours * 60 * 60 * 1000);
    await database.query(
      `INSERT INTO admin_sessions (token_hash, csrf_token, username, expires_at) VALUES ($1, $2, $3, $4)`,
      [hashToken(rawToken), csrfToken, settings.username, expires]
    );
    setSessionCookie(reply, rawToken, settings.secureCookie, settings.sessionHours * 60 * 60);
    return { data: { username: settings.username, csrfToken, expiresAt: expires.toISOString() } };
  });

  app.post('/admin/api/logout', async (request, reply) => {
    let secure = false;
    try { secure = config().secureCookie; } catch { /* logout remains safe when configuration is incomplete */ }
    const raw = cookies(request.headers.cookie).cafetch_admin_session;
    const session = raw ? await sessionFor(request, database) : null;
    if (session && request.headers['x-csrf-token'] !== session.csrfToken) return error(reply, 403, 'Invalid CSRF token.');
    if (raw) await database.query('DELETE FROM admin_sessions WHERE token_hash = $1', [hashToken(raw)]);
    clearSessionCookie(reply, secure);
    return { data: { loggedOut: true } };
  });

  app.get('/admin/api/me', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    return session ? { data: { username: session.username, csrfToken: session.csrfToken } } : reply;
  });

  app.get('/admin/api/overview', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const result = await database.query<Row>(`
      SELECT
        (SELECT count(*)::int FROM cafes) AS total_cafes,
        (SELECT count(*)::int FROM cafe_branches WHERE status = 'published') AS published_cafes,
        (SELECT count(*)::int FROM cafe_branches WHERE status = 'draft') AS draft_cafes,
        (SELECT count(*)::int FROM cafe_photos WHERE approval_status = 'approved' AND is_usable) AS approved_photos,
        (SELECT count(*)::int FROM cafe_photos WHERE approval_status = 'pending') AS pending_photos,
        (SELECT count(*)::int FROM cafe_photos WHERE approval_status = 'rejected') AS rejected_photos,
        (SELECT count(*)::int FROM cafe_branches b WHERE NOT EXISTS (SELECT 1 FROM cafe_branch_tags t WHERE t.cafe_branch_id = b.id)) AS cafes_missing_moods,
        (SELECT count(*)::int FROM cafe_branches b WHERE NOT EXISTS (SELECT 1 FROM cafe_photos p WHERE p.cafe_branch_id = b.id AND p.approval_status = 'approved' AND p.is_usable AND p.source_name <> 'cafetch')) AS cafes_missing_genuine_photos,
        (SELECT count(DISTINCT cafe_branch_id)::int FROM cafe_reports WHERE status = 'pending') AS pending_reported_cafes,
        (SELECT count(*)::int FROM cafe_reports WHERE status = 'pending') AS pending_reports
    `);
    return { data: result.rows[0] ?? {} };
  });

  app.get<{ Querystring: { q?: string; status?: string } }>('/admin/api/cafes', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
    const status = request.query.status;
    if (status && !['draft', 'published', 'archived'].includes(status)) return error(reply, 400, 'Invalid status filter.');
    const values: unknown[] = [];
    const where = ['TRUE'];
    if (query) { values.push(`%${query}%`); where.push(`(c.name ILIKE $${values.length} OR b.branch_name ILIKE $${values.length} OR b.address ILIKE $${values.length} OR b.area ILIKE $${values.length})`); }
    if (status) { values.push(status); where.push(`b.status = $${values.length}`); }
    const result = await database.query<Row>(`
      SELECT b.id, c.id AS cafe_id, c.name, b.branch_name, b.address, b.area, b.city, b.status,
             b.latitude, b.longitude, b.featured,
             (SELECT count(*)::int FROM cafe_photos p WHERE p.cafe_branch_id = b.id) AS photo_count,
             (SELECT count(*)::int FROM cafe_branch_tags t WHERE t.cafe_branch_id = b.id) AS mood_count,
             EXISTS (SELECT 1 FROM cafe_photos p WHERE p.cafe_branch_id = b.id AND p.approval_status = 'approved' AND p.is_usable AND p.source_name <> 'cafetch') AS has_genuine_photo
      FROM cafe_branches b INNER JOIN cafes c ON c.id = b.cafe_id
      WHERE ${where.join(' AND ')} ORDER BY c.name, b.branch_name NULLS FIRST, b.id LIMIT 200`, values);
    return { data: result.rows };
  });

  app.get<{ Params: { id: string } }>('/admin/api/cafes/:id', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const id = uuid(request.params.id, 'id');
    const [branch, photos, tags] = await Promise.all([
      database.query<Row>('SELECT b.*, c.name FROM cafe_branches b INNER JOIN cafes c ON c.id = b.cafe_id WHERE b.id = $1', [id]),
      database.query<Row>('SELECT * FROM cafe_photos WHERE cafe_branch_id = $1 ORDER BY position, id', [id]),
      database.query<Row>(`SELECT t.id, t.slug, t.label, bt.evidence_note, bt.evidence_url, bt.assigned_by, bt.assigned_at FROM cafe_branch_tags bt INNER JOIN editorial_tags t ON t.id = bt.editorial_tag_id WHERE bt.cafe_branch_id = $1 ORDER BY t.label`, [id]),
    ]);
    if (!branch.rows[0]) return error(reply, 404, 'Café branch not found.');
    return { data: { branch: branch.rows[0], photos: photos.rows, tags: tags.rows } };
  });

  app.get<{ Querystring: { status?: string; q?: string } }>('/admin/api/photos', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const status = request.query.status ?? 'pending';
    if (!['pending', 'approved', 'rejected', 'all'].includes(status)) return error(reply, 400, 'Invalid photo status.');
    const query = typeof request.query.q === 'string' ? request.query.q.trim() : '';
    const values: unknown[] = [];
    const where = ['TRUE'];
    if (status !== 'all') { values.push(status); where.push(`p.approval_status = $${values.length}`); }
    if (query) { values.push(`%${query}%`); where.push(`(c.name ILIKE $${values.length} OR b.branch_name ILIKE $${values.length} OR p.source_name ILIKE $${values.length})`); }
    const result = await database.query<Row>(`
      SELECT p.*, b.id AS branch_id, b.branch_name, b.address, c.name AS cafe_name
      FROM cafe_photos p INNER JOIN cafe_branches b ON b.id = p.cafe_branch_id INNER JOIN cafes c ON c.id = b.cafe_id
      WHERE ${where.join(' AND ')} ORDER BY c.name, b.branch_name NULLS FIRST, p.position, p.id LIMIT 500`, values);
    const groups = new Map<string, { branch: Row; photos: Row[] }>();
    for (const row of result.rows) {
      const key = String(row.branch_id);
      const group = groups.get(key) ?? { branch: { id: row.branch_id, cafeName: row.cafe_name, branchName: row.branch_name, address: row.address }, photos: [] as Row[] };
      group.photos.push(row);
      groups.set(key, group);
    }
    return { data: { groups: [...groups.values()] } };
  });

  app.get('/admin/api/moods', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const result = await database.query<Row>('SELECT id, slug, label FROM editorial_tags ORDER BY label');
    return { data: result.rows };
  });

  app.patch<{ Params: { id: string }; Body: Body }>('/admin/api/photos/:id/review', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const photoId = uuid(request.params.id, 'id');
      const review = parseDecision(body(request));
      const result = await reviewPhoto(database, photoId, review, session.username);
      return { data: result };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Invalid photo review.'); }
  });

  app.post<{ Body: Body }>('/admin/api/photos/bulk-review', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    const input = body(request);
    if (!Array.isArray(input.photoIds) || input.photoIds.length < 1 || input.photoIds.length > 100) return error(reply, 400, 'photoIds must contain 1 to 100 photos.');
    try {
      const review = parseDecision(input);
      if (review.decision === 'pending') throw new Error('Bulk review requires approve or reject.');
      await database.query('BEGIN');
      const reviewed = [];
      for (const item of input.photoIds) reviewed.push(await reviewPhoto(database, uuid(item, 'photoId'), review, session.username));
      await database.query('COMMIT');
      return { data: { reviewed: reviewed.length } };
    } catch (caught) {
      await database.query('ROLLBACK');
      return error(reply, 400, caught instanceof Error ? caught.message : 'Bulk review failed.');
    }
  });

  app.post<{ Params: { id: string } }>('/admin/api/photos/:id/primary', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const photoId = uuid(request.params.id, 'id');
      await database.query('BEGIN');
      const target = await database.query<Row>(`SELECT id, cafe_branch_id FROM cafe_photos WHERE id = $1 AND approval_status = 'approved' AND is_usable = TRUE`, [photoId]);
      if (!target.rows[0]) throw new Error('Only an approved, usable photo can be primary.');
      await database.query('UPDATE cafe_photos SET is_primary = FALSE, updated_at = now() WHERE cafe_branch_id = $1', [target.rows[0].cafe_branch_id]);
      await database.query('UPDATE cafe_photos SET is_primary = TRUE, updated_at = now() WHERE id = $1', [photoId]);
      await database.query('COMMIT');
      await audit(database, session.username, 'photo.set-primary', 'photo', photoId, { cafeBranchId: target.rows[0].cafe_branch_id });
      return { data: { id: photoId, primary: true } };
    } catch (caught) { await database.query('ROLLBACK'); return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to select primary photo.'); }
  });

  app.post<{ Body: Body }>('/admin/api/cafes', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const input = branchInput(body(request), true);
      if ((input.latitude === null) !== (input.longitude === null) || (input.latitude !== null && !input.coordinateSource)) throw new Error('Latitude, longitude, and coordinate source must be supplied together.');
      if (input.ratingValue !== null && !input.ratingSource) throw new Error('Rating source is required when a rating is supplied.');
      const cafe = await database.query<Row>('INSERT INTO cafes (name) VALUES ($1) RETURNING id', [input.name]);
      const result = await database.query<Row>(`INSERT INTO cafe_branches (cafe_id, branch_name, address, area, city, latitude, longitude, coordinate_source, rating_value, rating_source, review_count, price_level, cost_for_two_inr, parking_available, opening_hours, editorial_summary, featured) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`, [cafe.rows[0]?.id, input.branchName ?? null, input.address, input.area ?? null, input.city, input.latitude, input.longitude, input.coordinateSource ?? null, input.ratingValue, input.ratingSource ?? null, input.reviewCount, input.priceLevel, input.costForTwoInr, input.parkingAvailable, input.openingHours, input.editorialSummary ?? null, input.featured]);
      const id = String(result.rows[0]?.id);
      await audit(database, session.username, 'cafe.create', 'branch', id, { cafeId: cafe.rows[0]?.id });
      return reply.code(201).send({ data: { id } });
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to create café.'); }
  });

  app.patch<{ Params: { id: string }; Body: Body }>('/admin/api/cafes/:id', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const id = uuid(request.params.id, 'id');
      const input = branchInput(body(request), false);
      const current = await database.query<Row>('SELECT cafe_id, latitude, longitude, coordinate_source FROM cafe_branches WHERE id = $1', [id]);
      if (!current.rows[0]) return error(reply, 404, 'Café branch not found.');
      const values: unknown[] = [];
      const assignments: string[] = [];
      const fields: Array<[string, unknown]> = [
        ['branch_name', input.branchName], ['address', input.address], ['area', input.area], ['city', input.city], ['latitude', input.latitude], ['longitude', input.longitude], ['coordinate_source', input.coordinateSource], ['rating_value', input.ratingValue], ['rating_source', input.ratingSource], ['review_count', input.reviewCount], ['price_level', input.priceLevel], ['cost_for_two_inr', input.costForTwoInr], ['parking_available', input.parkingAvailable], ['opening_hours', input.openingHours], ['editorial_summary', input.editorialSummary], ['featured', input.featured],
      ];
      const submitted = body(request);
      for (const [field, value] of fields) {
        const key = { branch_name: 'branchName', address: 'address', area: 'area', city: 'city', latitude: 'latitude', longitude: 'longitude', coordinate_source: 'coordinateSource', rating_value: 'ratingValue', rating_source: 'ratingSource', review_count: 'reviewCount', price_level: 'priceLevel', cost_for_two_inr: 'costForTwoInr', parking_available: 'parkingAvailable', opening_hours: 'openingHours', editorial_summary: 'editorialSummary', featured: 'featured' }[field] as string;
        if (Object.prototype.hasOwnProperty.call(submitted, key)) { values.push(value); assignments.push(`${field} = $${values.length}`); }
      }
      if (Object.prototype.hasOwnProperty.call(submitted, 'name')) {
        const name = text(submitted.name, 'name', true); values.push(name); await database.query('UPDATE cafes SET name = $1, updated_at = now() WHERE id = $2', [name, current.rows[0].cafe_id]);
      }
      const nextLatitude = Object.prototype.hasOwnProperty.call(submitted, 'latitude') ? input.latitude : current.rows[0].latitude;
      const nextLongitude = Object.prototype.hasOwnProperty.call(submitted, 'longitude') ? input.longitude : current.rows[0].longitude;
      const nextSource = Object.prototype.hasOwnProperty.call(submitted, 'coordinateSource') ? input.coordinateSource : current.rows[0].coordinate_source;
      if ((nextLatitude === null) !== (nextLongitude === null) || (nextLatitude !== null && !nextSource)) throw new Error('Latitude, longitude, and coordinate source must remain consistent.');
      if (Object.prototype.hasOwnProperty.call(submitted, 'latitude') || Object.prototype.hasOwnProperty.call(submitted, 'longitude') || Object.prototype.hasOwnProperty.call(submitted, 'coordinateSource')) assignments.push('coordinates_verified_at = NULL');
      if (Object.prototype.hasOwnProperty.call(submitted, 'ratingValue')) {
        if (input.ratingValue !== null && !input.ratingSource) throw new Error('Rating source is required when a rating is supplied.');
        if (input.ratingValue === null && !Object.prototype.hasOwnProperty.call(submitted, 'ratingSource')) assignments.push('rating_source = NULL');
        assignments.push('rating_verified_at = NULL');
      }
      if (assignments.length) { values.push(id); await database.query(`UPDATE cafe_branches SET ${assignments.join(', ')}, updated_at = now() WHERE id = $${values.length}`, values); }
      await audit(database, session.username, 'cafe.update', 'branch', id, { fields: Object.keys(submitted) });
      return { data: { id } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to update café.'); }
  });

  app.post<{ Params: { id: string }; Body: Body }>('/admin/api/cafes/:id/status', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const id = uuid(request.params.id, 'id');
      const status = text(body(request).status, 'status', true);
      if (status !== 'published' && status !== 'draft' && status !== 'archived') throw new Error('Invalid café status.');
      await database.query('UPDATE cafe_branches SET status = $1, updated_at = now() WHERE id = $2', [status, id]);
      await audit(database, session.username, `cafe.${status}`, 'branch', id, {});
      return { data: { id, status } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to change café status.'); }
  });

  app.put<{ Params: { id: string }; Body: Body }>('/admin/api/cafes/:id/moods', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const branchId = uuid(request.params.id, 'id');
      const moods = body(request).moods;
      if (!Array.isArray(moods) || moods.length > 5 || moods.some((item) => typeof item !== 'object' || item === null)) throw new Error('moods must contain at most five evidence-backed tags.');
      const normalized = moods.map((item) => {
        const value = item as Body;
        const slug = text(value.slug, 'mood slug', true) as string;
        if (!allowedMoods.has(slug)) throw new Error('Unsupported mood tag.');
        const note = text(value.evidenceNote, 'evidenceNote', true) as string;
        return { slug, note, url: optionalUrl(value.evidenceUrl, 'evidenceUrl') };
      });
      await database.query('BEGIN');
      await database.query('DELETE FROM cafe_branch_tags WHERE cafe_branch_id = $1', [branchId]);
      for (const mood of normalized) {
        const tag = await database.query<Row>('SELECT id FROM editorial_tags WHERE slug = $1', [mood.slug]);
        if (!tag.rows[0]) throw new Error('Mood taxonomy is not seeded.');
        await database.query('INSERT INTO cafe_branch_tags (cafe_branch_id, editorial_tag_id, evidence_note, evidence_url, assigned_by, assigned_at) VALUES ($1,$2,$3,$4,$5,now())', [branchId, tag.rows[0].id, mood.note, mood.url, session.username]);
      }
      await database.query('COMMIT');
      await audit(database, session.username, 'moods.replace', 'branch', branchId, { moods: normalized.map(({ slug }) => slug) });
      return { data: { branchId, moods: normalized } };
    } catch (caught) { await database.query('ROLLBACK'); return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to update moods.'); }
  });

  app.get('/admin/api/reports', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const result = await database.query<Row>(`
      SELECT b.id AS branch_id, c.name AS cafe_name, b.branch_name, b.address, b.area, b.city,
        COALESCE(o.global_visibility, 'visible') AS global_visibility,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', p.id, 'imageUrl', p.image_url, 'thumbnailUrl', p.thumbnail_url,
          'isPrimary', p.is_primary, 'approvalStatus', p.approval_status, 'isUsable', p.is_usable
        ) ORDER BY p.is_primary DESC, p.position, p.id) FROM cafe_photos p WHERE p.cafe_branch_id = b.id), '[]'::jsonb) AS photos,
        COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'id', r.id, 'reason', r.reason, 'details', r.details, 'status', r.status,
          'createdAt', r.created_at, 'username', u.username,
          'reporterHistoryCount', (SELECT count(*)::int FROM cafe_reports h WHERE h.user_id = r.user_id)
        ) ORDER BY r.created_at DESC) FROM cafe_reports r INNER JOIN cafe_users u ON u.id = r.user_id
          WHERE r.cafe_branch_id = b.id AND r.status = 'pending'), '[]'::jsonb) AS reports
      FROM cafe_branches b INNER JOIN cafes c ON c.id = b.cafe_id
      LEFT JOIN cafe_moderation_overrides o ON o.cafe_branch_id = b.id
      WHERE EXISTS (SELECT 1 FROM cafe_reports r WHERE r.cafe_branch_id = b.id AND r.status = 'pending')
         OR o.global_visibility = 'hidden'
      ORDER BY (SELECT min(r.created_at) FROM cafe_reports r WHERE r.cafe_branch_id = b.id AND r.status = 'pending'), c.name, b.id`);
    return { data: result.rows };
  });

  app.post<{ Params: { id: string } }>('/admin/api/reports/:id/dismiss', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const id = uuid(request.params.id, 'id');
      const result = await database.query('UPDATE cafe_reports SET status = \'dismissed\', resolution = \'dismissed\', resolved_by = $1, resolved_at = now() WHERE cafe_branch_id = $2 AND status = \'pending\'', [session.username, id]);
      await audit(database, session.username, 'reports.dismiss', 'branch', id, { count: result.rowCount ?? 0 });
      return { data: { id, status: 'dismissed' } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to dismiss reports.'); }
  });

  app.post<{ Params: { id: string } }>('/admin/api/reports/:id/hide', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const id = uuid(request.params.id, 'id');
      const exists = await database.query('SELECT 1 FROM cafe_branches WHERE id = $1', [id]);
      if (!exists.rows[0]) return error(reply, 404, 'Café branch not found.');
      await database.query(`INSERT INTO cafe_moderation_overrides (cafe_branch_id, global_visibility, updated_by) VALUES ($1, 'hidden', $2)
        ON CONFLICT (cafe_branch_id) DO UPDATE SET global_visibility = 'hidden', updated_by = EXCLUDED.updated_by, updated_at = now()`, [id, session.username]);
      await database.query(`UPDATE cafe_reports SET status = 'actioned', resolution = 'globally-hidden', resolved_by = $1, resolved_at = now() WHERE cafe_branch_id = $2 AND status = 'pending'`, [session.username, id]);
      await audit(database, session.username, 'reports.hide-global', 'branch', id);
      return { data: { id, globalVisibility: 'hidden' } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to hide café.'); }
  });

  app.post<{ Params: { id: string } }>('/admin/api/reports/:id/restore', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const id = uuid(request.params.id, 'id');
      await database.query(`INSERT INTO cafe_moderation_overrides (cafe_branch_id, global_visibility, updated_by) VALUES ($1, 'visible', $2)
        ON CONFLICT (cafe_branch_id) DO UPDATE SET global_visibility = 'visible', updated_by = EXCLUDED.updated_by, updated_at = now()`, [id, session.username]);
      await audit(database, session.username, 'reports.restore-global', 'branch', id);
      return { data: { id, globalVisibility: 'visible' } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to restore café.'); }
  });

  app.post<{ Params: { id: string }; Body: Body }>('/admin/api/reports/:id/cover', async (request, reply) => {
    const session = await requireAdmin(request as RequestWithSession, reply, database);
    if (!session) return reply;
    try {
      const branchId = uuid(request.params.id, 'id');
      const photoId = uuid(body(request).photoId, 'photoId');
      await database.query('BEGIN');
      const photo = await database.query<Row>(`SELECT id FROM cafe_photos WHERE id = $1 AND cafe_branch_id = $2 AND approval_status = 'approved' AND is_usable = TRUE`, [photoId, branchId]);
      if (!photo.rows[0]) throw new Error('Only an approved, usable photo from this café can be selected.');
      await database.query('UPDATE cafe_photos SET is_primary = FALSE, updated_at = now() WHERE cafe_branch_id = $1', [branchId]);
      await database.query('UPDATE cafe_photos SET is_primary = TRUE, updated_at = now() WHERE id = $1', [photoId]);
      await database.query(`INSERT INTO cafe_moderation_overrides (cafe_branch_id, global_visibility, cover_photo_id, updated_by) VALUES ($1, 'visible', $2, $3)
        ON CONFLICT (cafe_branch_id) DO UPDATE SET cover_photo_id = EXCLUDED.cover_photo_id, updated_by = EXCLUDED.updated_by, updated_at = now()`, [branchId, photoId, session.username]);
      await database.query('COMMIT');
      await audit(database, session.username, 'reports.correct-cover', 'branch', branchId, { photoId });
      return { data: { id: branchId, photoId } };
    } catch (caught) { await database.query('ROLLBACK'); return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to correct cover photo.'); }
  });

  app.get('/admin/api/audit', async (request, reply) => {
    if (!(await requireAdmin(request as RequestWithSession, reply, database))) return reply;
    const result = await database.query<Row>('SELECT id, actor, action, entity_type, entity_id, details, created_at FROM admin_audit_logs ORDER BY created_at DESC LIMIT 100');
    return { data: result.rows };
  });
}
