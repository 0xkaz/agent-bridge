import type { D1Database } from '@cloudflare/workers-types';

export interface Env {
  DB: D1Database;
  GOOGLE_CLIENT_ID: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  org_id: string;
  created_at: string;
}

export interface Org {
  id: string;
  name: string;
  slug: string;
  domain: string | null;
  created_at: string;
}

export interface Project {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface Column {
  id: string;
  project_id: string;
  name: string;
  key: string;
  position: number;
  archived_at: string | null;
  created_at: string;
}

export interface Task {
  id: string;
  project_id: string;
  title: string;
  description: string | null;
  column_id: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface Comment {
  id: string;
  task_id: string;
  body: string;
  created_by: string;
  created_at: string;
}

export interface TaskHistory {
  id: string;
  task_id: string;
  action: string;
  payload: string;
  message: string;
  actor: string;
  created_at: string;
}

export interface Token {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  created_at: string;
  revoked_at: string | null;
}

export interface Invitation {
  id: string;
  org_id: string;
  email: string;
  token: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
}
