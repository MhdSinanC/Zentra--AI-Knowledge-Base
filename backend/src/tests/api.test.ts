import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import request from 'supertest';
import { createApp } from '../app';
import { pool } from '../db/pool';
import { signAccessToken } from '../utils/jwt';

const app = createApp();

afterEach(() => {
  mock.restoreAll();
});

describe('API integration & security checks', () => {
  it('GET /api/health returns 200 when database and pgvector are ready', async () => {
    mock.method(pool, 'query', async () => ({
      rows: [{ pgvector_enabled: true }],
    }));

    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database, 'connected');
    assert.equal(res.body.pgvector, true);
    assert.equal(JSON.stringify(res.body).includes('GEMINI_API_KEY'), false);
  });

  it('GET /api/health returns 503 degraded when database is unavailable', async () => {
    mock.method(pool, 'query', async () => {
      throw new Error('ECONNREFUSED');
    });

    const res = await request(app).get('/api/health');
    assert.equal(res.status, 503);
    assert.equal(res.body.status, 'degraded');
    assert.equal(res.body.database, 'disconnected');
  });

  it('returns 404 NOT_FOUND for unknown routes', async () => {
    const res = await request(app).get('/api/does-not-exist');
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'NOT_FOUND');
  });

  it('returns 400 INVALID_JSON for malformed JSON payloads', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .set('Content-Type', 'application/json')
      .send('{bad json');

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_JSON');
  });

  it('returns 400 VALIDATION_ERROR for invalid register payload', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'not-an-email' });

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  it('returns 401 UNAUTHORIZED on protected routes without JWT', async () => {
    const res = await request(app).get('/api/workspaces');
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHORIZED');
  });

  it('returns 400 INVALID_WORKSPACE_ID when workspaceId is not a UUID', async () => {
    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'alice@example.com',
      name: 'Alice',
    });

    const res = await request(app)
      .get('/api/workspaces/not-a-uuid/documents')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'INVALID_WORKSPACE_ID');
  });

  it('enforces multi-tenant isolation (403 FORBIDDEN for non-members)', async () => {
    mock.method(pool, 'query', async () => ({ rows: [] }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'outsider@example.com',
      name: 'Outsider',
    });

    const res = await request(app)
      .get('/api/workspaces/22222222-2222-4222-8222-222222222222/documents')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
  });

  it('blocks workspace members from uploading PDFs (403 INSUFFICIENT_ROLE)', async () => {
    mock.method(pool, 'query', async () => ({ rows: [{ role: 'member' }] }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'member@example.com',
      name: 'Member',
    });

    const res = await request(app)
      .post('/api/workspaces/22222222-2222-4222-8222-222222222222/documents')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'INSUFFICIENT_ROLE');
  });

  it('prevents admins or owners from removing themselves (400 CANNOT_REMOVE_SELF)', async () => {
    mock.method(pool, 'query', async () => ({ rows: [{ role: 'admin' }] }));

    const selfId = '11111111-1111-4111-8111-111111111111';
    const token = signAccessToken({
      id: selfId,
      email: 'admin@example.com',
      name: 'Admin',
    });

    const res = await request(app)
      .delete(
        `/api/workspaces/22222222-2222-4222-8222-222222222222/members/${selfId}`,
      )
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'CANNOT_REMOVE_SELF');
  });

  it('prevents admins from removing other admins (403 INSUFFICIENT_ROLE)', async () => {
    mock.method(pool, 'query', async () => ({ rows: [{ role: 'admin' }] }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'admin@example.com',
      name: 'Admin',
    });

    const res = await request(app)
      .delete(
        '/api/workspaces/22222222-2222-4222-8222-222222222222/members/33333333-3333-4333-8333-333333333333',
      )
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'INSUFFICIENT_ROLE');
  });

  it('prevents non-owners from deleting a workspace (403 INSUFFICIENT_ROLE)', async () => {
    mock.method(pool, 'query', async () => ({ rows: [{ role: 'admin' }] }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'admin@example.com',
      name: 'Admin',
    });

    const res = await request(app)
      .delete('/api/workspaces/22222222-2222-4222-8222-222222222222')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'INSUFFICIENT_ROLE');
  });

  it('prevents deleting the default signup workspace (400 CANNOT_DELETE_DEFAULT_WORKSPACE)', async () => {
    let callCount = 0;
    mock.method(pool, 'query', async () => {
      callCount += 1;
      if (callCount === 1) {
        return { rows: [{ role: 'owner' }] };
      }
      return { rows: [{ id: '22222222-2222-4222-8222-222222222222', is_default: true }] };
    });

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'owner@example.com',
      name: 'Owner',
    });

    const res = await request(app)
      .delete('/api/workspaces/22222222-2222-4222-8222-222222222222')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'CANNOT_DELETE_DEFAULT_WORKSPACE');
  });

  it('requires authentication for DELETE /api/auth/me (401 UNAUTHORIZED)', async () => {
    const res = await request(app).delete('/api/auth/me');

    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'UNAUTHORIZED');
  });

  it('deletes owned workspaces and user account atomically on DELETE /api/auth/me', async () => {
    const queries: string[] = [];
    let released = false;

    mock.method(pool, 'connect', async () => ({
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('DELETE FROM users')) {
          return { rowCount: 1, rows: [] };
        }
        return { rowCount: 2, rows: [] };
      },
      release: () => {
        released = true;
      },
    }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'owner@example.com',
      name: 'Owner',
    });

    const res = await request(app)
      .delete('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 204);
    assert.equal(released, true);
    assert.equal(queries[0], 'BEGIN');
    assert.ok(queries[1].includes('DELETE FROM workspaces'));
    assert.ok(queries[2].includes('DELETE FROM users'));
    assert.equal(queries[3], 'COMMIT');
  });

  it('rolls back and returns 404 USER_NOT_FOUND when deleting missing account', async () => {
    const queries: string[] = [];
    let released = false;

    mock.method(pool, 'connect', async () => ({
      query: async (sql: string) => {
        queries.push(sql);
        if (sql.includes('DELETE FROM users')) {
          return { rowCount: 0, rows: [] };
        }
        return { rowCount: 0, rows: [] };
      },
      release: () => {
        released = true;
      },
    }));

    const token = signAccessToken({
      id: '11111111-1111-4111-8111-111111111111',
      email: 'missing@example.com',
      name: 'Missing',
    });

    const res = await request(app)
      .delete('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, 'USER_NOT_FOUND');
    assert.equal(released, true);
    assert.equal(queries[queries.length - 1], 'ROLLBACK');
  });
});
