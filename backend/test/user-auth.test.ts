import assert from 'node:assert/strict';
import test from 'node:test';

import Fastify from 'fastify';

import { registerUserRoutes } from '../src/user-auth';

type User = { id: string; username: string; password_hash?: string };
type Session = { userId: string; tokenHash: string; expiresAt: number };
type Hide = { userId: string; cafeBranchId: string };
type Report = { id: string; userId: string; cafeBranchId: string; reason: string; details: string | null; status: string; createdAt: number };

const branchIds = Array.from({ length: 12 }, (_, index) => `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`);

function fakeDatabase() {
  const users: User[] = [];
  const sessions: Session[] = [];
  const hides: Hide[] = [];
  const reports: Report[] = [];
  let sequence = 0;

  const database = {
    async query(text: string, values: unknown[] = []) {
      if (text.includes('INSERT INTO cafe_users')) {
        const user = { id: `user-${++sequence}`, username: String(values[0]), password_hash: String(values[1]) };
        users.push(user);
        return { rows: [{ id: user.id, username: user.username }] };
      }
      if (text.includes('SELECT id, username, password_hash FROM cafe_users')) {
        const user = users.find((item) => item.username === values[0]);
        return { rows: user ? [user] : [] };
      }
      if (text.includes('INSERT INTO cafe_user_sessions')) {
        sessions.push({ userId: String(values[0]), tokenHash: String(values[1]), expiresAt: Date.now() + 60_000 });
        return { rows: [{ expires_at: new Date(Date.now() + 60_000).toISOString() }] };
      }
      if (text.includes('FROM cafe_user_sessions')) {
        const session = sessions.find((item) => item.tokenHash === values[0] && item.expiresAt > Date.now());
        const user = users.find((item) => item.id === session?.userId);
        return { rows: user ? [{ id: user.id, username: user.username }] : [] };
      }
      if (text.includes('SELECT cafe_branch_id FROM cafe_user_hides')) {
        return { rows: hides.filter((item) => item.userId === values[0]).map((item) => ({ cafe_branch_id: item.cafeBranchId })) };
      }
      if (text.includes('SELECT 1 FROM cafe_branches')) {
        return { rows: branchIds.includes(String(values[0])) ? [{ '?column?': 1 }] : [] };
      }
      if (text.includes('INSERT INTO cafe_user_hides')) {
        if (!hides.some((item) => item.userId === values[0] && item.cafeBranchId === values[1])) {
          hides.push({ userId: String(values[0]), cafeBranchId: String(values[1]) });
        }
        return { rows: [] };
      }
      if (text.includes('DELETE FROM cafe_user_hides')) {
        const remaining = hides.filter((item) => item.userId !== values[0] || item.cafeBranchId !== values[1]);
        hides.splice(0, hides.length, ...remaining);
        return { rows: [] };
      }
      if (text.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (text.includes('SELECT 1 FROM cafe_reports')) {
        return { rows: reports.some((item) => item.userId === values[0] && item.cafeBranchId === values[1] && item.status === 'pending') ? [{ '?column?': 1 }] : [] };
      }
      if (text.includes('SELECT count(*)::int AS count FROM cafe_reports')) {
        return { rows: [{ count: reports.filter((item) => item.userId === values[0]).length }] };
      }
      if (text.includes('INSERT INTO cafe_reports')) {
        const report = {
          id: `report-${++sequence}`,
          userId: String(values[0]),
          cafeBranchId: String(values[1]),
          reason: String(values[2]),
          details: values[3] === null ? null : String(values[3]),
          status: 'pending',
          createdAt: Date.now(),
        };
        reports.push(report);
        return { rows: [{ id: report.id, created_at: new Date(report.createdAt).toISOString() }] };
      }
      if (text.includes('DELETE FROM cafe_user_sessions')) return { rows: [] };
      throw new Error(`Unexpected query: ${text}`);
    },
  };

  return { database, users, sessions, hides, reports };
}

test('end-user auth, hides, duplicate reports, and daily report limit', async () => {
  const store = fakeDatabase();
  const app = Fastify({ logger: false });
  registerUserRoutes(app, () => store.database);

  try {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me/hides' })).statusCode, 401);

    const registration = await app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { username: 'cafe-fan', password: 'correct-horse-battery' },
    });
    assert.equal(registration.statusCode, 201);
    const token = registration.json().data.token as string;
    assert.ok(token);

    const me = await app.inject({ method: 'GET', url: '/v1/auth/me', headers: { authorization: `Bearer ${token}` } });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().data.user.username, 'cafe-fan');

    const cafeId = branchIds[0]!;
    assert.equal((await app.inject({ method: 'POST', url: `/v1/me/hides/${cafeId}`, headers: { authorization: `Bearer ${token}` } })).statusCode, 200);
    assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/me/hides', headers: { authorization: `Bearer ${token}` } })).json().data, [cafeId]);
    assert.equal((await app.inject({ method: 'DELETE', url: `/v1/me/hides/${cafeId}`, headers: { authorization: `Bearer ${token}` } })).statusCode, 200);
    assert.deepEqual((await app.inject({ method: 'GET', url: '/v1/me/hides', headers: { authorization: `Bearer ${token}` } })).json().data, []);

    const report = await app.inject({
      method: 'POST',
      url: `/v1/cafes/${cafeId}/reports`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'incorrect-information', details: 'The listed hours are wrong.' },
    });
    assert.equal(report.statusCode, 201);
    assert.equal(report.json().data.status, 'pending');

    const duplicate = await app.inject({
      method: 'POST',
      url: `/v1/cafes/${cafeId}/reports`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'other' },
    });
    assert.equal(duplicate.statusCode, 409);

    for (const id of branchIds.slice(1, 10)) {
      const response = await app.inject({
        method: 'POST',
        url: `/v1/cafes/${id}/reports`,
        headers: { authorization: `Bearer ${token}` },
        payload: { reason: 'not-suitable' },
      });
      assert.equal(response.statusCode, 201);
    }

    const limited = await app.inject({
      method: 'POST',
      url: `/v1/cafes/${branchIds[10]}/reports`,
      headers: { authorization: `Bearer ${token}` },
      payload: { reason: 'other' },
    });
    assert.equal(limited.statusCode, 429);
    assert.equal(store.reports.length, 10);
  } finally {
    await app.close();
  }
});
