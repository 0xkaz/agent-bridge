/// <reference types="@cloudflare/vitest-pool-workers" />
import { env, createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { describe, it, expect, beforeAll } from 'vitest';
import app from '../src/index';
import { Database } from '../src/db';
import schemaSql from '../src/db/schema.sql?raw';

async function applySchema() {
  const statements = schemaSql
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const sql of statements) {
    await env.DB.prepare(`${sql};`).run();
  }
}

async function seedUser(): Promise<{ token: string }> {
  const db = new Database(env.DB);
  const org = await db.createOrg('Test Org', 'test-org', null);
  const { raw } = await db.upsertUser('google_123', 'test@example.com', 'Test User', null, org.id);
  return { token: raw };
}

describe('health endpoint', () => {
  it('returns ok', async () => {
    const request = new Request('http://localhost/health');
    const ctx = createExecutionContext();
    const response = await app.fetch(request, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean };
    expect(body.ok).toBe(true);
  });
});

describe('auth', () => {
  beforeAll(applySchema);

  it('rejects missing token', async () => {
    const request = new Request('http://localhost/api/auth/me');
    const ctx = createExecutionContext();
    const response = await app.fetch(request, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(401);
  });

  it('returns current user with valid token', async () => {
    const { token } = await seedUser();
    const request = new Request('http://localhost/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx = createExecutionContext();
    const response = await app.fetch(request, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { user: { email: string } };
    expect(body.user.email).toBe('test@example.com');
  });
});

describe('tokens', () => {
  beforeAll(applySchema);

  it('lists tokens', async () => {
    const { token } = await seedUser();
    const request = new Request('http://localhost/api/tokens', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx = createExecutionContext();
    const response = await app.fetch(request, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { tokens: { name: string }[] };
    expect(body.tokens.length).toBeGreaterThanOrEqual(1);
  });

  it('creates and revokes a token', async () => {
    const { token } = await seedUser();
    const createReq = new Request('http://localhost/api/tokens', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Token' }),
    });
    const ctx = createExecutionContext();
    const createRes = await app.fetch(createReq, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(createRes.status).toBe(201);
    const createBody = (await createRes.json()) as { token: { id: string; token: string; name: string } };
    expect(createBody.token.name).toBe('Test Token');

    const revokeReq = new Request(`http://localhost/api/tokens/${createBody.token.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx2 = createExecutionContext();
    const revokeRes = await app.fetch(revokeReq, env, ctx2);
    await waitOnExecutionContext(ctx2);
    expect(revokeRes.status).toBe(204);

    // Revoked token should not authenticate
    const meReq = new Request('http://localhost/api/auth/me', {
      headers: { Authorization: `Bearer ${createBody.token.token}` },
    });
    const ctx3 = createExecutionContext();
    const meRes = await app.fetch(meReq, env, ctx3);
    await waitOnExecutionContext(ctx3);
    expect(meRes.status).toBe(401);
  });
});

describe('projects', () => {
  beforeAll(applySchema);

  it('creates a project', async () => {
    const { token } = await seedUser();
    const meReq = new Request('http://localhost/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx0 = createExecutionContext();
    const meRes = await app.fetch(meReq, env, ctx0);
    await waitOnExecutionContext(ctx0);
    const meBody = (await meRes.json()) as { user: { org_id: string } };
    const org = await new Database(env.DB).getOrgById(meBody.user.org_id);

    const request = new Request(`http://localhost/api/orgs/${org!.slug}/projects`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Test Project', slug: 'test-project' }),
    });
    const ctx = createExecutionContext();
    const response = await app.fetch(request, env, ctx);
    await waitOnExecutionContext(ctx);
    expect(response.status).toBe(201);
    const body = (await response.json()) as { project: { name: string; id: string } };
    expect(body.project.name).toBe('Test Project');

    const getReq = new Request(`http://localhost/api/projects/${body.project.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx2 = createExecutionContext();
    const getRes = await app.fetch(getReq, env, ctx2);
    await waitOnExecutionContext(ctx2);
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as { project: { name: string } };
    expect(getBody.project.name).toBe('Test Project');

    const columnsReq = new Request(`http://localhost/api/projects/${body.project.id}/columns`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx3 = createExecutionContext();
    const columnsRes = await app.fetch(columnsReq, env, ctx3);
    await waitOnExecutionContext(ctx3);
    const columnsBody = (await columnsRes.json()) as { columns: { id: string; name: string }[] };
    const ids = columnsBody.columns.map((c) => c.id);
    expect(ids.length).toBe(3);

    const reorderReq = new Request(`http://localhost/api/projects/${body.project.id}/columns/reorder`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ordered_ids: ids.slice().reverse() }),
    });
    const ctx4 = createExecutionContext();
    const reorderRes = await app.fetch(reorderReq, env, ctx4);
    await waitOnExecutionContext(ctx4);
    expect(reorderRes.status).toBe(200);
    const reorderBody = (await reorderRes.json()) as { columns: { id: string; name: string }[] };
    expect(reorderBody.columns.map((c) => c.id)).toEqual(ids.slice().reverse());
  });
});


describe('invitations', () => {
  beforeAll(applySchema);

  it('creates, fetches, and accepts an invitation', async () => {
    const { token } = await seedUser();
    const meReq = new Request('http://localhost/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx0 = createExecutionContext();
    const meRes = await app.fetch(meReq, env, ctx0);
    await waitOnExecutionContext(ctx0);
    const meBody = (await meRes.json()) as { user: { org_id: string } };
    const org = await new Database(env.DB).getOrgById(meBody.user.org_id);

    const inviteReq = new Request(`http://localhost/api/orgs/${org!.slug}/invitations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'invited@example.com' }),
    });
    const ctx1 = createExecutionContext();
    const inviteRes = await app.fetch(inviteReq, env, ctx1);
    await waitOnExecutionContext(ctx1);
    expect(inviteRes.status).toBe(201);
    const inviteBody = (await inviteRes.json()) as { invitation: { token: string; email: string } };
    expect(inviteBody.invitation.email).toBe('invited@example.com');

    const publicReq = new Request(`http://localhost/api/invitations/${inviteBody.invitation.token}`);
    const ctx2 = createExecutionContext();
    const publicRes = await app.fetch(publicReq, env, ctx2);
    await waitOnExecutionContext(ctx2);
    expect(publicRes.status).toBe(200);

    const listReq = new Request(`http://localhost/api/orgs/${org!.slug}/invitations`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const ctx3 = createExecutionContext();
    const listRes = await app.fetch(listReq, env, ctx3);
    await waitOnExecutionContext(ctx3);
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { invitations: { email: string }[] };
    expect(listBody.invitations.length).toBe(1);

    // Create invited user and accept
    const invitedOrg = await new Database(env.DB).createOrg('Invited Org', 'invited-org', null);
    const { raw: invitedTokenRaw } = await new Database(env.DB).upsertUser(
      'google_invited',
      'invited@example.com',
      'Invited User',
      null,
      invitedOrg.id
    );

    const acceptReq = new Request(`http://localhost/api/invitations/${inviteBody.invitation.token}/accept`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${invitedTokenRaw}` },
    });
    const ctx4 = createExecutionContext();
    const acceptRes = await app.fetch(acceptReq, env, ctx4);
    await waitOnExecutionContext(ctx4);
    expect(acceptRes.status).toBe(200);

    // Accepting again should fail
    const ctx5 = createExecutionContext();
    const accept2Res = await app.fetch(acceptReq, env, ctx5);
    await waitOnExecutionContext(ctx5);
    expect(accept2Res.status).toBe(400);
  });
});
