import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { z } from 'zod';
import { Database } from '../db';
import { AuthError, getOrCreateUser, requireAuth, verifyGoogleToken } from '../auth';
import type { Env, User } from '../types';
import { SseBroadcaster } from '../sse';

const broadcaster = new SseBroadcaster();

function errorJson(message: string) {
  return { error: message };
}

export function createApiRoutes(): Hono<{ Bindings: Env }> {
  const app = new Hono<{ Bindings: Env }>();

  app.post(
    '/auth/google',
    zValidator(
      'json',
      z.object({
        id_token: z.string(),
      })
    ),
    async (c) => {
      const { id_token } = c.req.valid('json');
      if (!c.env.GOOGLE_CLIENT_ID) {
        return c.json(errorJson('GOOGLE_CLIENT_ID is not configured'), 500 as never);
      }
      try {
        const payload = await verifyGoogleToken(id_token, c.env.GOOGLE_CLIENT_ID);
        const db = new Database(c.env.DB);
        const { user, raw } = await getOrCreateUser(db, payload);
        return c.json({
          user: { id: user.id, email: user.email, name: user.name, picture: user.picture },
          token: raw,
        });
      } catch (err) {
        return c.json(errorJson(err instanceof Error ? err.message : 'Invalid token'), 401 as never);
      }
    }
  );

  app.get('/auth/me', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      return c.json({ user: { id: user.id, email: user.email, name: user.name, picture: user.picture, org_id: user.org_id } });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/orgs', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const orgs = await db.listOrgsForUser(user.id);
      return c.json({ orgs });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/orgs',
    zValidator(
      'json',
      z.object({
        name: z.string().min(1),
        slug: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const { name, slug } = c.req.valid('json');
        const existing = await db.getOrgBySlug(slug);
        if (existing) {
          return c.json(errorJson('Org slug already exists'), 409 as never);
        }
        const org = await db.createOrg(name, slug, null);
        await db.addUserToOrg(user.id, org.id);
        await db.updateUserActiveOrg(user.id, org.id);
        return c.json({ org }, 201);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.patch(
    '/users/me/org',
    zValidator(
      'json',
      z.object({
        org_id: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const { org_id } = c.req.valid('json');
        const orgs = await db.listOrgsForUser(user.id);
        if (!orgs.find((o) => o.id === org_id)) {
          return c.json(errorJson('Org not found'), 404 as never);
        }
        await db.updateUserActiveOrg(user.id, org_id);
        return c.body(null, 204);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.get('/orgs/:org/projects', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const org = await db.getOrgBySlug(c.req.param('org'));
      if (!org || !(await db.isUserInOrg(user.id, org.id))) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const projects = await db.listProjects(org.id);
      return c.json({ projects });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/orgs/:org/projects',
    zValidator(
      'json',
      z.object({
        name: z.string().min(1),
        slug: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const org = await db.getOrgBySlug(c.req.param('org'));
        if (!org || !(await db.isUserInOrg(user.id, org.id))) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { name, slug } = c.req.valid('json');
        const existing = await db.getProjectBySlug(org.id, slug);
        if (existing) {
          return c.json(errorJson('Project slug already exists'), 409 as never);
        }
        const project = await db.createProject(org.id, name, slug);
        return c.json({ project }, 201);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  async function requireProjectAccess(db: Database, user: User, projectId: string) {
    const project = await db.getProject(projectId);
    if (!project || !(await db.isUserInOrg(user.id, project.org_id))) {
      return null;
    }
    return project;
  }

  app.get('/projects/:project', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const project = await requireProjectAccess(db, user, c.req.param('project'));
      if (!project) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      return c.json({ project });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/projects/:project/columns', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const project = await requireProjectAccess(db, user, c.req.param('project'));
      if (!project) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const columns = await db.listColumns(project.id);
      return c.json({ columns });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/projects/:project/columns',
    zValidator(
      'json',
      z.object({
        name: z.string().min(1),
        key: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const projectId = c.req.param('project');
        const project = await requireProjectAccess(db, user, projectId);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { name, key } = c.req.valid('json');

        const existing = await db.getColumnByKey(projectId, key);
        if (existing) {
          return c.json(errorJson('Column key already exists'), 409 as never);
        }

        const columns = await db.listColumns(projectId);
        const column = await db.createColumn(projectId, name, key, columns.length);
        return c.json({ column }, 201);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.patch(
    '/projects/:project/columns/reorder',
    zValidator(
      'json',
      z.object({
        ordered_ids: z.array(z.string().min(1)),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const projectId = c.req.param('project');
        const project = await requireProjectAccess(db, user, projectId);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { ordered_ids } = c.req.valid('json');
        const columns = await db.reorderColumns(projectId, ordered_ids);
        return c.json({ columns });
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        if (err instanceof Error) {
          return c.json(errorJson(err.message), 400 as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.patch(
    '/projects/:project/columns/:column',
    zValidator(
      'json',
      z.object({
        name: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const columnId = c.req.param('column');
        const column = await db.getColumn(columnId);
        if (!column || column.project_id !== c.req.param('project')) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const project = await requireProjectAccess(db, user, column.project_id);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { name } = c.req.valid('json');
        const updated = await db.updateColumn(columnId, name);
        return c.json({ column: updated });
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.patch(
    '/projects/:project/columns/:column/position',
    zValidator(
      'json',
      z.object({
        direction: z.enum(['left', 'right']),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const projectId = c.req.param('project');
        const columnId = c.req.param('column');
        const column = await db.getColumn(columnId);
        if (!column || column.project_id !== projectId) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const project = await requireProjectAccess(db, user, projectId);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }

        const columns = await db.listColumns(projectId);
        const index = columns.findIndex((col) => col.id === columnId);
        if (index === -1) {
          return c.json(errorJson('Not found'), 404 as never);
        }

        const { direction } = c.req.valid('json');
        const swapIndex = direction === 'left' ? index - 1 : index + 1;
        if (swapIndex < 0 || swapIndex >= columns.length) {
          return c.json(errorJson('Cannot move further'), 400 as never);
        }

        const current = columns[index];
        const target = columns[swapIndex];
        await Promise.all([
          db.updateColumnPosition(current.id, target.position),
          db.updateColumnPosition(target.id, current.position),
        ]);

        const updatedColumns = await db.listColumns(projectId);
        return c.json({ columns: updatedColumns });
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.delete('/projects/:project/columns/:column', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const columnId = c.req.param('column');
      const column = await db.getColumn(columnId);
      if (!column || column.project_id !== c.req.param('project')) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const project = await db.getProject(column.project_id);
      if (!project || !(await db.isUserInOrg(user.id, project.org_id))) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const taskCount = await db.countTasksInColumn(columnId);
      if (taskCount > 0) {
        return c.json(errorJson('Column contains tasks'), 409 as never);
      }
      await db.archiveColumn(columnId);
      return c.body(null, 204);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/projects/:project/tasks', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const project = await requireProjectAccess(db, user, c.req.param('project'));
      if (!project) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const tasks = await db.listTasks(project.id);
      return c.json({ tasks });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/projects/:project/tasks',
    zValidator(
      'json',
      z.object({
        title: z.string().min(1),
        description: z.string().optional(),
        column_id: z.string().optional(),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const projectId = c.req.param('project');
        const project = await requireProjectAccess(db, user, projectId);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { title, description, column_id } = c.req.valid('json');

        let columnId = column_id;
        if (!columnId) {
          const columns = await db.listColumns(projectId);
          const first = columns[0];
          if (!first) {
            return c.json(errorJson('Project has no columns'), 400 as never);
          }
          columnId = first.id;
        } else {
          const column = await db.getColumn(columnId);
          if (!column || column.project_id !== projectId) {
            return c.json(errorJson('Invalid column'), 400 as never);
          }
        }

        const task = await db.createTask(projectId, title, description ?? null, columnId, user.name);
        broadcaster.broadcast({ type: 'task_created', payload: task }, project.org_id);
        return c.json({ task }, 201);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.patch(
    '/tasks/:task',
    zValidator(
      'json',
      z.object({
        column_id: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const { column_id } = c.req.valid('json');
        const existing = await db.getTask(c.req.param('task'));
        if (!existing) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const project = await requireProjectAccess(db, user, existing.project_id);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const column = await db.getColumn(column_id);
        if (!column || column.project_id !== existing.project_id) {
          return c.json(errorJson('Invalid column'), 400 as never);
        }
        const task = await db.updateTaskColumn(c.req.param('task'), column_id, user.name, column.name);
        if (!task) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        broadcaster.broadcast({ type: 'task_updated', payload: task }, project.org_id);
        return c.json({ task });
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.post(
    '/tasks/:task/comments',
    zValidator(
      'json',
      z.object({
        body: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const task = await db.getTask(c.req.param('task'));
        if (!task) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const project = await requireProjectAccess(db, user, task.project_id);
        if (!project) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { body } = c.req.valid('json');
        const comment = await db.createComment(c.req.param('task'), body, user.name);
        broadcaster.broadcast({ type: 'comment_created', payload: comment }, project.org_id);
        return c.json({ comment }, 201);
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.get('/projects/:project/history', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const project = await requireProjectAccess(db, user, c.req.param('project'));
      if (!project) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const history = await db.recentHistoryByProject(project.id);
      return c.json({ history });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/tasks/:task/comments', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const task = await db.getTask(c.req.param('task'));
      if (!task) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const project = await requireProjectAccess(db, user, task.project_id);
      if (!project) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const comments = await db.listComments(c.req.param('task'));
      return c.json({ comments });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/tokens', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const tokens = await db.listTokens(user.id);
      return c.json({
        tokens: tokens.map((t) => ({
          id: t.id,
          name: t.name,
          prefix: t.prefix,
          created_at: t.created_at,
          revoked_at: t.revoked_at,
        })),
      });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/tokens',
    zValidator(
      'json',
      z.object({
        name: z.string().min(1),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const { name } = c.req.valid('json');
        const { token, raw } = await db.createToken(user.id, name);
        return c.json(
          {
            token: {
              id: token.id,
              name: token.name,
              prefix: token.prefix,
              token: raw,
              created_at: token.created_at,
            },
          },
          201
        );
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.delete('/tokens/:id', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const token = await db.getTokenById(c.req.param('id'));
      if (!token || token.user_id !== user.id) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      await db.revokeToken(token.id);
      return c.body(null, 204);
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/events', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const token = c.req.query('token') ?? c.req.header('Authorization')?.slice(7) ?? null;
      if (!token) {
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
      const user = await db.getUserByToken(token);
      if (!user) {
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
      const orgs = await db.listOrgsForUser(user.id);
      return new Response(broadcaster.byteStream(orgs.map((o) => o.id)), {
        headers: {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
        },
      });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.post(
    '/orgs/:org/invitations',
    zValidator(
      'json',
      z.object({
        email: z.string().email(),
      })
    ),
    async (c) => {
      const db = new Database(c.env.DB);
      try {
        const user = await requireAuth(db, c.req.header('Authorization') ?? null);
        const org = await db.getOrgBySlug(c.req.param('org'));
        if (!org || !(await db.isUserInOrg(user.id, org.id))) {
          return c.json(errorJson('Not found'), 404 as never);
        }
        const { email } = c.req.valid('json');
        const invitation = await db.createInvitation(org.id, email);
        return c.json(
          {
            invitation: {
              id: invitation.id,
              email: invitation.email,
              token: invitation.token,
              created_at: invitation.created_at,
              expires_at: invitation.expires_at,
            },
          },
          201
        );
      } catch (err) {
        if (err instanceof AuthError) {
          return c.json(errorJson(err.message), err.status as never);
        }
        return c.json(errorJson('Unauthorized'), 401 as never);
      }
    }
  );

  app.get('/orgs/:org/invitations', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const org = await db.getOrgBySlug(c.req.param('org'));
      if (!org || !(await db.isUserInOrg(user.id, org.id))) {
        return c.json(errorJson('Not found'), 404 as never);
      }
      const invitations = await db.listPendingInvitationsForOrg(org.id);
      return c.json({ invitations });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  app.get('/invitations/:token', async (c) => {
    const db = new Database(c.env.DB);
    const invitation = await db.getInvitationByToken(c.req.param('token'));
    if (!invitation || invitation.accepted_at || invitation.expires_at < new Date().toISOString()) {
      return c.json(errorJson('Invitation not found or expired'), 404 as never);
    }
    const org = await db.getOrgById(invitation.org_id);
    return c.json({
      invitation: {
        id: invitation.id,
        email: invitation.email,
        org: org ? { id: org.id, name: org.name, slug: org.slug } : null,
        expires_at: invitation.expires_at,
      },
    });
  });

  app.post('/invitations/:token/accept', async (c) => {
    const db = new Database(c.env.DB);
    try {
      const user = await requireAuth(db, c.req.header('Authorization') ?? null);
      const accepted = await db.acceptInvitation(c.req.param('token'), user.id);
      if (!accepted) {
        return c.json(errorJson('Invitation not found, expired, or email mismatch'), 400 as never);
      }
      const org = await db.getOrgById(accepted.org_id);
      return c.json({ org });
    } catch (err) {
      if (err instanceof AuthError) {
        return c.json(errorJson(err.message), err.status as never);
      }
      return c.json(errorJson('Unauthorized'), 401 as never);
    }
  });

  return app;
}

export { broadcaster };
