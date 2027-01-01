import assert from 'node:assert/strict';
import test from 'node:test';

import type { Pool } from 'pg';

import { buildApp } from '../src/app';
import { hashAdminPassword } from '../src/admin';

function mockDatabase() {
  const database = {
    query: async (text: string) => {
      if (text.includes('SELECT username, csrf_token')) {
        return { rows: [{ username: 'admin', csrf_token: 'csrf-test' }] };
      }
      return { rows: [] };
    },
  } as unknown as Pick<Pool, 'query'>;
  return database;
}

test('reporting and personal-hide routes require user or admin authentication', async () => {
  const previousUsername = process.env.ADMIN_USERNAME;
  const previousPasswordHash = process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD_HASH = await hashAdminPassword('test-password-12345');
  const app = buildApp({ database: mockDatabase(), logger: false });
  try {
    assert.equal((await app.inject({ method: 'GET', url: '/v1/me/hides' })).statusCode, 401);
    assert.equal((await app.inject({ method: 'GET', url: '/admin/api/reports' })).statusCode, 401);
  } finally {
    await app.close();
    if (previousUsername === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = previousUsername;
    if (previousPasswordHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = previousPasswordHash;
  }
});

test('admin routes require a session and CSRF token for mutations', async () => {
  const previousUsername = process.env.ADMIN_USERNAME;
  const previousPasswordHash = process.env.ADMIN_PASSWORD_HASH;
  process.env.ADMIN_USERNAME = 'admin';
  process.env.ADMIN_PASSWORD_HASH = await hashAdminPassword('test-password-12345');

  const app = buildApp({ database: mockDatabase(), logger: false });

  try {
    const unauthorized = await app.inject({ method: 'GET', url: '/admin/api/overview' });
    assert.equal(unauthorized.statusCode, 401);

    const login = await app.inject({
      method: 'POST',
      url: '/admin/api/login',
      payload: { username: 'admin', password: 'test-password-12345' },
    });
    assert.equal(login.statusCode, 200);
    const cookie = login.headers['set-cookie'];
    assert.ok(cookie);

    const mutation = await app.inject({
      method: 'POST',
      url: '/admin/api/cafes/11111111-1111-4111-8111-111111111111/status',
      headers: { cookie: Array.isArray(cookie) ? cookie[0] : cookie },
      payload: { status: 'published' },
    });
    assert.equal(mutation.statusCode, 403);

    const authorized = await app.inject({
      method: 'GET',
      url: '/admin/api/me',
      headers: { cookie: Array.isArray(cookie) ? cookie[0] : cookie },
    });
    assert.equal(authorized.statusCode, 200);
    assert.equal(authorized.json().data.username, 'admin');
  } finally {
    await app.close();
    if (previousUsername === undefined) delete process.env.ADMIN_USERNAME;
    else process.env.ADMIN_USERNAME = previousUsername;
    if (previousPasswordHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = previousPasswordHash;
  }
});
