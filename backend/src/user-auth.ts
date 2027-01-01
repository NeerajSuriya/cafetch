import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient, QueryResultRow } from 'pg';

const scrypt = promisify(scryptCallback);
type Database = Pick<Pool, 'query'> & Partial<Pick<Pool, 'connect'>>;
type Row = QueryResultRow & Record<string, unknown>;
type User = { id: string; username: string };
type AuthRequest = FastifyRequest & { cafeUser?: User };
type Body = Record<string, unknown>;

const reasons = new Set(['not-suitable', 'incorrect-cover', 'incorrect-information', 'permanently-closed', 'other']);
const sessionHours = 720;

function hashToken(value: string) { return createHash('sha256').update(value).digest('hex'); }
function token() { return randomBytes(32).toString('base64url'); }
function error(reply: FastifyReply, statusCode: number, message: string) {
  return reply.code(statusCode).send({ error: { code: 'auth_request_failed', message } });
}
function body(request: FastifyRequest): Body {
  return request.body && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body as Body : {};
}
function text(value: unknown, field: string, max: number) {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) throw new Error(`${field} must be a non-empty string.`);
  return value.trim();
}
function uuid(value: unknown, field: string) {
  const result = text(value, field, 100);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(result)) throw new Error(`${field} must be a UUID.`);
  return result;
}
async function hashPassword(password: string) {
  if (password.length < 10 || password.length > 200) throw new Error('Password must contain 10–200 characters.');
  const salt = randomBytes(16).toString('base64url');
  const derived = await scrypt(password, Buffer.from(salt, 'base64url'), 32) as Buffer;
  return `scrypt$${salt}$${derived.toString('hex')}`;
}
async function verifyPassword(password: string, encoded: string) {
  try {
    const [algorithm, salt, expected] = encoded.split('$');
    if (algorithm !== 'scrypt' || !salt || !expected || !/^[0-9a-f]+$/i.test(expected)) return false;
    const derived = await scrypt(password, Buffer.from(salt, 'base64url'), 32) as Buffer;
    const target = Buffer.from(expected, 'hex');
    return target.length === derived.length && timingSafeEqual(target, derived);
  } catch { return false; }
}
function bearer(request: FastifyRequest) {
  const value = request.headers.authorization;
  return value?.startsWith('Bearer ') ? value.slice(7).trim() : null;
}
async function sessionFor(request: FastifyRequest, db: Database): Promise<User | null> {
  const raw = bearer(request);
  if (!raw) return null;
  const result = await db.query<Row>(
    `SELECT cafe_users.id, cafe_users.username FROM cafe_user_sessions
     INNER JOIN cafe_users ON cafe_users.id = cafe_user_sessions.user_id
     WHERE cafe_user_sessions.token_hash = $1 AND cafe_user_sessions.expires_at > now()`,
    [hashToken(raw)]
  );
  const row = result.rows[0];
  return row ? { id: String(row.id), username: String(row.username) } : null;
}
async function requireUser(request: AuthRequest, reply: FastifyReply, db: Database) {
  const user = await sessionFor(request, db);
  if (!user) { error(reply, 401, 'Sign in is required.'); return null; }
  request.cafeUser = user;
  return user;
}
async function createSession(db: Database, userId: string) {
  const raw = token();
  const result = await db.query<Row>(
    `INSERT INTO cafe_user_sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, now() + ($3 * interval '1 hour')) RETURNING expires_at`,
    [userId, hashToken(raw), sessionHours]
  );
  return { token: raw, expiresAt: result.rows[0]?.expires_at };
}
async function withTransaction<T>(db: Database, work: (client: PoolClient | Database) => Promise<T>) {
  if (!db.connect) return work(db);
  const client = await db.connect();
  try { await client.query('BEGIN'); const value = await work(client); await client.query('COMMIT'); return value; }
  catch (error) { await client.query('ROLLBACK'); throw error; }
  finally { client.release(); }
}

export function registerUserRoutes(app: FastifyInstance, database: () => Database) {
  app.post('/v1/auth/register', async (request, reply) => {
    try {
      const input = body(request);
      const username = text(input.username, 'username', 60).toLowerCase();
      if (!/^[a-z0-9][a-z0-9_.-]{2,59}$/.test(username)) throw new Error('Username must be 3–60 letters, numbers, dots, dashes, or underscores.');
      const passwordHash = await hashPassword(text(input.password, 'password', 200));
      const created = await database().query<Row>(
        `INSERT INTO cafe_users (username, password_hash) VALUES ($1, $2) RETURNING id, username`,
        [username, passwordHash]
      );
      const user = created.rows[0];
      if (!user) throw new Error('Unable to create account.');
      const session = await createSession(database(), String(user.id));
      return reply.code(201).send({ data: { user: { id: String(user.id), username: String(user.username) }, ...session } });
    } catch (caught) {
      if (caught instanceof Error && /duplicate key|unique/i.test(caught.message)) return error(reply, 409, 'That username is already taken.');
      return error(reply, 400, caught instanceof Error ? caught.message : 'Invalid registration.');
    }
  });

  app.post('/v1/auth/login', async (request, reply) => {
    try {
      const input = body(request);
      const username = text(input.username, 'username', 60).toLowerCase();
      const password = text(input.password, 'password', 200);
      const result = await database().query<Row>('SELECT id, username, password_hash FROM cafe_users WHERE username = $1', [username]);
      const row = result.rows[0];
      if (!row || !(await verifyPassword(password, String(row.password_hash)))) return error(reply, 401, 'Invalid username or password.');
      const session = await createSession(database(), String(row.id));
      return { data: { user: { id: String(row.id), username: String(row.username) }, ...session } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Invalid sign in.'); }
  });

  app.get('/v1/auth/me', async (request, reply) => {
    const user = await requireUser(request as AuthRequest, reply, database());
    return user ? { data: { user } } : undefined;
  });

  app.delete('/v1/auth/logout', async (request) => {
    const raw = bearer(request);
    if (raw) await database().query('DELETE FROM cafe_user_sessions WHERE token_hash = $1', [hashToken(raw)]);
    return { data: { loggedOut: true } };
  });

  app.get('/v1/me/hides', async (request, reply) => {
    const user = await requireUser(request as AuthRequest, reply, database());
    if (!user) return undefined;
    const result = await database().query<Row>('SELECT cafe_branch_id FROM cafe_user_hides WHERE user_id = $1 ORDER BY created_at DESC', [user.id]);
    return { data: result.rows.map((row) => String(row.cafe_branch_id)) };
  });

  app.post<{ Params: { id: string } }>('/v1/me/hides/:id', async (request, reply) => {
    try {
      const id = uuid(request.params.id, 'café id');
      const user = await requireUser(request as AuthRequest, reply, database());
      if (!user) return undefined;
      const branch = await database().query('SELECT 1 FROM cafe_branches WHERE id = $1', [id]);
      if (!branch.rows[0]) return error(reply, 404, 'Café not found.');
      await database().query('INSERT INTO cafe_user_hides (user_id, cafe_branch_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, id]);
      return { data: { hidden: true } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Invalid café id.'); }
  });

  app.delete<{ Params: { id: string } }>('/v1/me/hides/:id', async (request, reply) => {
    try {
      const id = uuid(request.params.id, 'café id');
      const user = await requireUser(request as AuthRequest, reply, database());
      if (!user) return undefined;
      await database().query('DELETE FROM cafe_user_hides WHERE user_id = $1 AND cafe_branch_id = $2', [user.id, id]);
      return { data: { hidden: false } };
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Invalid café id.'); }
  });

  app.post<{ Params: { id: string } }>('/v1/cafes/:id/reports', async (request, reply) => {
    try {
      const id = uuid(request.params.id, 'café id');
      const input = body(request);
      const reason = text(input.reason, 'reason', 40);
      if (!reasons.has(reason)) throw new Error('Unsupported report reason.');
      const details = input.details === undefined ? null : text(input.details, 'details', 2000);
      const user = await requireUser(request as AuthRequest, reply, database());
      if (!user) return undefined;
      return await withTransaction(database(), async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [user.id]);
        const branch = await client.query('SELECT 1 FROM cafe_branches WHERE id = $1', [id]);
        if (!branch.rows[0]) return error(reply, 404, 'Café not found.');
        const duplicate = await client.query(`SELECT 1 FROM cafe_reports WHERE user_id = $1 AND cafe_branch_id = $2 AND status = 'pending'`, [user.id, id]);
        if (duplicate.rows[0]) return error(reply, 409, 'You already have a pending report for this café.');
        const count = await client.query(`SELECT count(*)::int AS count FROM cafe_reports WHERE user_id = $1 AND created_at >= date_trunc('day', now())`, [user.id]);
        if (Number(count.rows[0]?.count ?? 0) >= 10) return error(reply, 429, 'Daily report limit reached.');
        const inserted = await client.query<Row>(
          `INSERT INTO cafe_reports (user_id, cafe_branch_id, reason, details) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
          [user.id, id, reason, details]
        );
        const report = inserted.rows[0];
        if (!report) throw new Error('Unable to save report.');
        return reply.code(201).send({ data: { id: String(report.id), status: 'pending' } });
      });
    } catch (caught) { return error(reply, 400, caught instanceof Error ? caught.message : 'Unable to submit report.'); }
  });
}

export { requireUser, sessionFor };
