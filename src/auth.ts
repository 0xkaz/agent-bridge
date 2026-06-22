import { jwtVerify, createRemoteJWKSet } from 'jose';
import type { Token, User } from './types';
import { Database } from './db';

const GOOGLE_JWKS_URL = new URL('https://www.googleapis.com/oauth2/v3/certs');

export interface GoogleTokenPayload {
  sub: string;
  email: string;
  name: string;
  picture?: string;
  hd?: string;
}

export async function verifyGoogleToken(
  idToken: string,
  clientId: string
): Promise<GoogleTokenPayload> {
  const jwks = createRemoteJWKSet(GOOGLE_JWKS_URL);
  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: 'https://accounts.google.com',
    audience: clientId,
  });
  return {
    sub: String(payload.sub),
    email: String(payload.email),
    name: String(payload.name ?? payload.email),
    picture: payload.picture ? String(payload.picture) : undefined,
    hd: payload.hd ? String(payload.hd) : undefined,
  };
}

export async function getOrCreateUser(
  db: Database,
  payload: GoogleTokenPayload
): Promise<{ user: User; token: Token; raw: string }> {
  // Each user gets a personal org instead of a shared domain org.
  // This avoids accidental org sharing for Gmail users and keeps data isolated by default.
  const orgSlug = slugify(`personal-${payload.sub}`);
  const orgName = payload.name || payload.email;

  let org = await db.getOrgBySlug(orgSlug);
  if (!org) {
    org = await db.createOrg(orgName, orgSlug, null);
  }

  return db.upsertUser(payload.sub, payload.email, payload.name, payload.picture ?? null, org.id);
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export async function requireAuth(
  db: Database,
  authorization: string | null
): Promise<User> {
  if (!authorization || !authorization.startsWith('Bearer ')) {
    throw new AuthError('Missing or invalid Authorization header', 401);
  }
  const token = authorization.slice(7);
  const user = await db.getUserByToken(token);
  if (!user) {
    throw new AuthError('Invalid token', 401);
  }
  return user;
}

export class AuthError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
    this.name = 'AuthError';
  }
}
