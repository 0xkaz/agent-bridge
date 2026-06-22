import { z } from 'zod';
import type { Database } from '../db';
import type { BroadcastMessage } from '../sse';
import type { Org, User } from '../types';

export const ListOrgsInput = z.object({});
export const ListProjectsInput = z.object({
  org_slug: z.string().describe('Organization slug'),
});
export const ListColumnsInput = z.object({
  org_slug: z.string().describe('Organization slug'),
  project_slug: z.string().describe('Project slug'),
});
export const CreateTaskInput = z.object({
  org_slug: z.string().describe('Organization slug'),
  project_slug: z.string().describe('Project slug'),
  title: z.string().describe('Task title'),
  description: z.string().optional().describe('Task description'),
  column_key: z.string().optional().describe('Column key (e.g. todo, in_progress, done). Defaults to the first column.'),
});
export const UpdateStatusInput = z.object({
  org_slug: z.string().describe('Organization slug'),
  task_id: z.string().describe('Task ID'),
  column_key: z.string().optional().describe('Target column key (e.g. todo, in_progress, done)'),
  column_id: z.string().optional().describe('Target column ID (use this if you know the exact column ID)'),
});
export const CommentInput = z.object({
  org_slug: z.string().describe('Organization slug'),
  task_id: z.string().describe('Task ID'),
  body: z.string().describe('Comment body'),
});

export async function listOrgs(db: Database, user: User) {
  const orgs = await db.listOrgsForUser(user.id);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(orgs, null, 2),
      },
    ],
  };
}

async function requireOrgAccess(db: Database, user: User, orgSlug: string): Promise<Org> {
  const org = await db.getOrgBySlug(orgSlug);
  if (!org) throw new Error(`Org not found: ${orgSlug}`);
  if (!(await db.isUserInOrg(user.id, org.id))) {
    throw new Error(`Access denied to org: ${orgSlug}`);
  }
  return org;
}

export async function listProjects(db: Database, user: User, input: z.infer<typeof ListProjectsInput>) {
  const org = await requireOrgAccess(db, user, input.org_slug);
  const projects = await db.listProjects(org.id);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(projects, null, 2),
      },
    ],
  };
}

export async function listColumns(db: Database, user: User, input: z.infer<typeof ListColumnsInput>) {
  const org = await requireOrgAccess(db, user, input.org_slug);
  const project = await db.getProjectBySlug(org.id, input.project_slug);
  if (!project) throw new Error(`Project not found: ${input.project_slug}`);
  const columns = await db.listColumns(project.id);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(columns, null, 2),
      },
    ],
  };
}

export async function createTask(
  db: Database,
  user: User,
  input: z.infer<typeof CreateTaskInput>,
  broadcast?: (message: BroadcastMessage, orgId: string) => void
) {
  const org = await requireOrgAccess(db, user, input.org_slug);
  const project = await db.getProjectBySlug(org.id, input.project_slug);
  if (!project) throw new Error(`Project not found: ${input.project_slug}`);

  let columnId: string | undefined;
  if (input.column_key) {
    const column = await db.getColumnByKey(project.id, input.column_key);
    if (!column) throw new Error(`Column not found: ${input.column_key}`);
    columnId = column.id;
  }

  const columns = await db.listColumns(project.id);
  const defaultColumnId = columns[0]?.id ?? '';
  const task = await db.createTask(
    project.id,
    input.title,
    input.description ?? null,
    columnId ?? defaultColumnId,
    user.name
  );
  if (broadcast) {
    broadcast({ type: 'task_created', payload: task }, org.id);
  }
  return {
    content: [
      {
        type: 'text',
        text: `Created task ${task.id}: ${task.title} (${task.column_id})`,
      },
    ],
  };
}

export async function updateStatus(
  db: Database,
  user: User,
  input: z.infer<typeof UpdateStatusInput>,
  broadcast?: (message: BroadcastMessage, orgId: string) => void
) {
  const org = await requireOrgAccess(db, user, input.org_slug);
  const task = await db.getTask(input.task_id);
  if (!task) throw new Error(`Task not found: ${input.task_id}`);
  const projects = await db.listProjects(org.id);
  if (!projects.find((p) => p.id === task.project_id)) {
    throw new Error('Task does not belong to the specified org');
  }

  let columnId = input.column_id;
  let columnName: string | undefined;
  if (!columnId && input.column_key) {
    const column = await db.getColumnByKey(task.project_id, input.column_key);
    if (!column) throw new Error(`Column not found: ${input.column_key}`);
    columnId = column.id;
    columnName = column.name;
  }
  if (!columnId) {
    throw new Error('Either column_id or column_key is required');
  }
  if (!columnName) {
    const column = await db.getColumn(columnId);
    if (!column || column.project_id !== task.project_id) {
      throw new Error('Column does not belong to the task project');
    }
    columnName = column.name;
  }

  const updated = await db.updateTaskColumn(task.id, columnId, user.name, columnName);
  if (broadcast && updated) {
    broadcast({ type: 'task_updated', payload: updated }, org.id);
  }
  return {
    content: [
      {
        type: 'text',
        text: `Updated task ${updated?.id} column to ${updated?.column_id}`,
      },
    ],
  };
}

export async function addComment(
  db: Database,
  user: User,
  input: z.infer<typeof CommentInput>,
  broadcast?: (message: BroadcastMessage, orgId: string) => void
) {
  const org = await requireOrgAccess(db, user, input.org_slug);
  const task = await db.getTask(input.task_id);
  if (!task) throw new Error(`Task not found: ${input.task_id}`);
  const projects = await db.listProjects(org.id);
  if (!projects.find((p) => p.id === task.project_id)) {
    throw new Error('Task does not belong to the specified org');
  }
  const comment = await db.createComment(task.id, input.body, user.name);
  if (broadcast) {
    broadcast({ type: 'comment_created', payload: comment }, org.id);
  }
  return {
    content: [
      {
        type: 'text',
        text: `Added comment ${comment.id} to task ${task.id}`,
      },
    ],
  };
}
