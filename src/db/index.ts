import type { D1Database } from '@cloudflare/workers-types';
import type { Column, Comment, Invitation, Org, Project, Task, TaskHistory, Token, User } from '../types';

function now(): string {
  return new Date().toISOString();
}

async function sha256Hex(input: string): Promise<string> {
  const buffer = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export class Database {
  constructor(private db: D1Database) {}

  async getUserByEmail(email: string): Promise<User | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .bind(email)
      .all<User>();
    return results?.[0] ?? null;
  }

  async getOrgBySlug(slug: string): Promise<Org | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM orgs WHERE slug = ?')
      .bind(slug)
      .all<Org>();
    return results?.[0] ?? null;
  }

  async getOrgById(id: string): Promise<Org | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM orgs WHERE id = ?')
      .bind(id)
      .all<Org>();
    return results?.[0] ?? null;
  }

  async createOrg(name: string, slug: string, domain: string | null): Promise<Org> {
    const org: Org = {
      id: generateId('org'),
      name,
      slug,
      domain,
      created_at: now(),
    };
    await this.db
      .prepare(
        'INSERT INTO orgs (id, name, slug, domain, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .bind(org.id, org.name, org.slug, org.domain, org.created_at)
      .run();
    return org;
  }

  async upsertUser(
    googleSub: string,
    email: string,
    name: string,
    picture: string | null,
    orgId: string
  ): Promise<{ user: User; token: Token; raw: string }> {
    const existing = await this.getUserByEmail(email);
    if (existing) {
      // Revoke previous web login tokens so sessions don't accumulate.
      await this.db
        .prepare('UPDATE tokens SET revoked_at = ? WHERE user_id = ? AND name = ? AND revoked_at IS NULL')
        .bind(now(), existing.id, 'Web login')
        .run();
      const { token, raw } = await this.createToken(existing.id, 'Web login');
      return { user: existing, token, raw };
    }
    const user: User = {
      id: googleSub,
      email,
      name,
      picture,
      org_id: orgId,
      created_at: now(),
    };
    await this.db
      .prepare(
        'INSERT INTO users (id, email, name, picture, org_id, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(user.id, user.email, user.name, user.picture, user.org_id, user.created_at)
      .run();
    await this.addUserToOrg(user.id, orgId);
    const { token, raw } = await this.createToken(user.id, 'Web login');
    return { user, token, raw };
  }

  async addUserToOrg(userId: string, orgId: string): Promise<void> {
    await this.db
      .prepare(
        'INSERT OR IGNORE INTO user_orgs (user_id, org_id, created_at) VALUES (?, ?, ?)'
      )
      .bind(userId, orgId, now())
      .run();
  }

  async listOrgsForUser(userId: string): Promise<Org[]> {
    const { results } = await this.db
      .prepare(
        `SELECT orgs.* FROM orgs
         JOIN user_orgs ON user_orgs.org_id = orgs.id
         WHERE user_orgs.user_id = ?
         ORDER BY orgs.created_at DESC`
      )
      .bind(userId)
      .all<Org>();
    return results ?? [];
  }

  async isUserInOrg(userId: string, orgId: string): Promise<boolean> {
    const { results } = await this.db
      .prepare('SELECT 1 FROM user_orgs WHERE user_id = ? AND org_id = ?')
      .bind(userId, orgId)
      .all<{ 1: number }>();
    return (results?.length ?? 0) > 0;
  }

  async updateUserActiveOrg(userId: string, orgId: string): Promise<void> {
    await this.db.prepare('UPDATE users SET org_id = ? WHERE id = ?').bind(orgId, userId).run();
  }

  async listProjects(orgId: string): Promise<Project[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM projects WHERE org_id = ? ORDER BY created_at DESC')
      .bind(orgId)
      .all<Project>();
    return results ?? [];
  }

  async getProjectBySlug(orgId: string, slug: string): Promise<Project | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM projects WHERE org_id = ? AND slug = ?')
      .bind(orgId, slug)
      .all<Project>();
    return results?.[0] ?? null;
  }

  async getProject(id: string): Promise<Project | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM projects WHERE id = ?')
      .bind(id)
      .all<Project>();
    return results?.[0] ?? null;
  }

  async createProject(orgId: string, name: string, slug: string): Promise<Project> {
    const project: Project = {
      id: generateId('proj'),
      org_id: orgId,
      name,
      slug,
      created_at: now(),
    };
    await this.db
      .prepare('INSERT INTO projects (id, org_id, name, slug, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(project.id, project.org_id, project.name, project.slug, project.created_at)
      .run();

    const defaultColumns = [
      { key: 'todo', name: 'To Do', position: 0 },
      { key: 'in_progress', name: 'In Progress', position: 1 },
      { key: 'done', name: 'Done', position: 2 },
    ];
    for (const col of defaultColumns) {
      await this.createColumn(project.id, col.name, col.key, col.position);
    }

    return project;
  }

  async listColumns(projectId: string): Promise<Column[]> {
    const { results } = await this.db
      .prepare(
        'SELECT * FROM columns WHERE project_id = ? AND archived_at IS NULL ORDER BY position ASC, created_at ASC'
      )
      .bind(projectId)
      .all<Column>();
    return results ?? [];
  }

  async countTasksInColumn(columnId: string): Promise<number> {
    const { results } = await this.db
      .prepare('SELECT COUNT(*) as count FROM tasks WHERE column_id = ?')
      .bind(columnId)
      .all<{ count: number }>();
    return results?.[0]?.count ?? 0;
  }

  async updateColumn(id: string, name: string): Promise<Column | null> {
    await this.db.prepare('UPDATE columns SET name = ? WHERE id = ?').bind(name, id).run();
    return this.getColumn(id);
  }

  async updateColumnPosition(id: string, position: number): Promise<Column | null> {
    await this.db.prepare('UPDATE columns SET position = ? WHERE id = ?').bind(position, id).run();
    return this.getColumn(id);
  }

  async archiveColumn(id: string): Promise<Column | null> {
    await this.db.prepare('UPDATE columns SET archived_at = ? WHERE id = ?').bind(now(), id).run();
    return this.getColumn(id);
  }

  async reorderColumns(projectId: string, orderedIds: string[]): Promise<Column[]> {
    const columns = await this.listColumns(projectId);
    const validIds = new Set(columns.map((c) => c.id));
    if (orderedIds.length !== columns.length || orderedIds.some((id) => !validIds.has(id))) {
      throw new Error('Invalid column order');
    }
    const stmt = this.db.prepare('UPDATE columns SET position = ? WHERE id = ?');
    const batch = orderedIds.map((id, index) => stmt.bind(index, id));
    await this.db.batch(batch);
    return this.listColumns(projectId);
  }

  async getColumn(id: string): Promise<Column | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM columns WHERE id = ?')
      .bind(id)
      .all<Column>();
    return results?.[0] ?? null;
  }

  async getColumnByKey(projectId: string, key: string): Promise<Column | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM columns WHERE project_id = ? AND key = ?')
      .bind(projectId, key)
      .all<Column>();
    return results?.[0] ?? null;
  }

  async createColumn(projectId: string, name: string, key: string, position: number): Promise<Column> {
    const column: Column = {
      id: generateId('col'),
      project_id: projectId,
      name,
      key,
      position,
      archived_at: null,
      created_at: now(),
    };
    await this.db
      .prepare(
        'INSERT INTO columns (id, project_id, name, key, position, archived_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        column.id,
        column.project_id,
        column.name,
        column.key,
        column.position,
        column.archived_at,
        column.created_at
      )
      .run();
    return column;
  }

  async listTasks(projectId: string): Promise<Task[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM tasks WHERE project_id = ? ORDER BY created_at DESC')
      .bind(projectId)
      .all<Task>();
    return results ?? [];
  }

  async getTask(id: string): Promise<Task | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM tasks WHERE id = ?')
      .bind(id)
      .all<Task>();
    return results?.[0] ?? null;
  }

  async createTask(
    projectId: string,
    title: string,
    description: string | null,
    columnId: string,
    createdBy: string
  ): Promise<Task> {
    const task: Task = {
      id: generateId('task'),
      project_id: projectId,
      title,
      description,
      column_id: columnId,
      created_by: createdBy,
      created_at: now(),
      updated_at: now(),
    };
    await this.db
      .prepare(
        'INSERT INTO tasks (id, project_id, title, description, column_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        task.id,
        task.project_id,
        task.title,
        task.description,
        task.column_id,
        task.created_by,
        task.created_at,
        task.updated_at
      )
      .run();
    const message = `${createdBy} created "${title}"`;
    await this.recordHistory(task.id, 'created', { title, description, column_id: columnId }, message, createdBy);
    return task;
  }

  async updateTaskColumn(id: string, columnId: string, actor: string, columnName?: string): Promise<Task | null> {
    await this.db
      .prepare('UPDATE tasks SET column_id = ?, updated_at = ? WHERE id = ?')
      .bind(columnId, now(), id)
      .run();
    const message = columnName
      ? `${actor} moved task to "${columnName}"`
      : `${actor} moved task`;
    await this.recordHistory(id, 'column_changed', { column_id: columnId }, message, actor);
    return this.getTask(id);
  }

  async listComments(taskId: string): Promise<Comment[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM comments WHERE task_id = ? ORDER BY created_at ASC')
      .bind(taskId)
      .all<Comment>();
    return results ?? [];
  }

  async createComment(taskId: string, body: string, createdBy: string): Promise<Comment> {
    const comment: Comment = {
      id: generateId('cmt'),
      task_id: taskId,
      body,
      created_by: createdBy,
      created_at: now(),
    };
    await this.db
      .prepare('INSERT INTO comments (id, task_id, body, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(comment.id, comment.task_id, comment.body, comment.created_by, comment.created_at)
      .run();
    await this.recordHistory(taskId, 'commented', { comment_id: comment.id, body }, `${createdBy} commented`, createdBy);
    return comment;
  }

  async recordHistory(taskId: string, action: string, payload: unknown, message: string, actor: string): Promise<void> {
    const history: TaskHistory = {
      id: generateId('hist'),
      task_id: taskId,
      action,
      payload: JSON.stringify(payload),
      message,
      actor,
      created_at: now(),
    };
    await this.db
      .prepare(
        'INSERT INTO task_history (id, task_id, action, payload, message, actor, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(history.id, history.task_id, history.action, history.payload, history.message, history.actor, history.created_at)
      .run();
  }

  async getUserByToken(token: string): Promise<User | null> {
    const tokenRow = await this.getToken(token);
    if (tokenRow && !tokenRow.revoked_at) {
      return this.getUserById(tokenRow.user_id);
    }
    return null;
  }

  async getUserById(id: string): Promise<User | null> {
    const { results } = await this.db.prepare('SELECT * FROM users WHERE id = ?').bind(id).all<User>();
    return results?.[0] ?? null;
  }

  async listTokens(userId: string): Promise<Token[]> {
    const { results } = await this.db
      .prepare('SELECT * FROM tokens WHERE user_id = ? ORDER BY created_at DESC')
      .bind(userId)
      .all<Token>();
    return results ?? [];
  }

  async getToken(token: string): Promise<Token | null> {
    const hash = await sha256Hex(token);
    const { results } = await this.db
      .prepare('SELECT * FROM tokens WHERE token_hash = ?')
      .bind(hash)
      .all<Token>();
    return results?.[0] ?? null;
  }

  async getTokenById(id: string): Promise<Token | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM tokens WHERE id = ?')
      .bind(id)
      .all<Token>();
    return results?.[0] ?? null;
  }

  async createToken(userId: string, name: string): Promise<{ token: Token; raw: string }> {
    const raw = generateId('tok');
    const prefix = raw.slice(0, 8);
    const token_hash = await sha256Hex(raw);
    const token: Token = {
      id: generateId('token'),
      user_id: userId,
      name,
      prefix,
      token_hash,
      created_at: now(),
      revoked_at: null,
    };
    await this.db
      .prepare(
        'INSERT INTO tokens (id, user_id, name, prefix, token_hash, created_at, revoked_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(token.id, token.user_id, token.name, token.prefix, token.token_hash, token.created_at, token.revoked_at)
      .run();
    return { token, raw };
  }

  async revokeToken(id: string): Promise<void> {
    await this.db.prepare('UPDATE tokens SET revoked_at = ? WHERE id = ?').bind(now(), id).run();
  }

  async recentHistoryByProject(projectId: string, limit = 50): Promise<TaskHistory[]> {
    const { results } = await this.db
      .prepare(
        `SELECT task_history.* FROM task_history
         JOIN tasks ON tasks.id = task_history.task_id
         WHERE tasks.project_id = ?
         ORDER BY task_history.created_at DESC
         LIMIT ?`
      )
      .bind(projectId, limit)
      .all<TaskHistory>();
    return results ?? [];
  }

  async createInvitation(orgId: string, email: string): Promise<Invitation> {
    const nowTime = now();
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const invitation: Invitation = {
      id: generateId('inv'),
      org_id: orgId,
      email: email.toLowerCase().trim(),
      token: generateId('invtok'),
      created_at: nowTime,
      expires_at: expiresAt,
      accepted_at: null,
      accepted_by: null,
    };
    await this.db
      .prepare(
        'INSERT INTO invitations (id, org_id, email, token, created_at, expires_at, accepted_at, accepted_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
      )
      .bind(
        invitation.id,
        invitation.org_id,
        invitation.email,
        invitation.token,
        invitation.created_at,
        invitation.expires_at,
        invitation.accepted_at,
        invitation.accepted_by
      )
      .run();
    return invitation;
  }

  async getInvitationByToken(token: string): Promise<Invitation | null> {
    const { results } = await this.db
      .prepare('SELECT * FROM invitations WHERE token = ?')
      .bind(token)
      .all<Invitation>();
    return results?.[0] ?? null;
  }

  async listPendingInvitationsForOrg(orgId: string): Promise<Invitation[]> {
    const { results } = await this.db
      .prepare(
        `SELECT * FROM invitations
         WHERE org_id = ? AND accepted_at IS NULL AND expires_at > ?
         ORDER BY created_at DESC`
      )
      .bind(orgId, now())
      .all<Invitation>();
    return results ?? [];
  }

  async acceptInvitation(token: string, userId: string): Promise<Invitation | null> {
    const invitation = await this.getInvitationByToken(token);
    if (!invitation || invitation.accepted_at || invitation.expires_at < now()) {
      return null;
    }

    const user = await this.getUserById(userId);
    if (!user || user.email.toLowerCase() !== invitation.email) {
      return null;
    }

    await this.db
      .prepare(
        'UPDATE invitations SET accepted_at = ?, accepted_by = ? WHERE token = ?'
      )
      .bind(now(), userId, token)
      .run();

    await this.addUserToOrg(userId, invitation.org_id);
    return this.getInvitationByToken(token);
  }
}
