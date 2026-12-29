import crypto from 'node:crypto';
import type { User } from '@prisma/client';
import type { UserDTO } from '@securelens/shared';
import argon2 from 'argon2';
import { env } from '../config';
import {
  createSession,
  createUserWithSession,
  deleteSessionByTokenHash,
  findActiveSessionByTokenHash,
  findUserByEmail,
  touchSessionLastSeen,
} from '../repositories/auth.repository';
import { ConflictError, UnauthorizedError } from '../utils';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456, // 19 MiB (OWASP minimum recommended for Argon2id)
  timeCost: 2,
  parallelism: 1,
} as const;

const SESSION_TOUCH_INTERVAL_MS = 60_000;

let cachedDummyHash: string | undefined;

async function getDummyPasswordHash(): Promise<string> {
  if (!cachedDummyHash) {
    cachedDummyHash = await argon2.hash('securelens-timing-mitigation-placeholder', ARGON2_OPTIONS);
  }
  return cachedDummyHash;
}

export function toUserDTO(user: User): UserDTO {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  };
}

export function generateRawSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHmac('sha256', env.SESSION_SECRET).update(rawToken).digest('hex');
}

/**
 * Derives a per-session CSRF token deterministically from the server-stored session hash.
 * Never persisted separately and never placed in localStorage/sessionStorage.
 */
export function deriveCsrfToken(sessionTokenHash: string): string {
  return crypto
    .createHmac('sha256', env.SESSION_SECRET)
    .update(`csrf:${sessionTokenHash}`)
    .digest('base64url');
}

export function verifyCsrfTokenMatch(expected: string, provided: string): boolean {
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export interface IssuedSessionResult {
  user: UserDTO;
  rawToken: string;
  csrfToken: string;
  expiresAt: Date;
}

export async function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): Promise<IssuedSessionResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = await findUserByEmail(normalizedEmail);
  if (existing) {
    throw new ConflictError('An account with this email already exists.', {
      code: 'EMAIL_ALREADY_EXISTS',
    });
  }

  const passwordHash = await argon2.hash(input.password, ARGON2_OPTIONS);
  const rawToken = generateRawSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_MS);

  const { user } = await createUserWithSession({
    name: input.name.trim(),
    email: normalizedEmail,
    passwordHash,
    tokenHash,
    expiresAt,
  });

  return {
    user: toUserDTO(user),
    rawToken,
    csrfToken: deriveCsrfToken(tokenHash),
    expiresAt,
  };
}

export async function loginUser(input: {
  email: string;
  password: string;
  previousRawToken?: string;
}): Promise<IssuedSessionResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const user = await findUserByEmail(normalizedEmail);

  // Mitigate timing-based user enumeration when the account does not exist.
  const hashToVerify = user ? user.passwordHash : await getDummyPasswordHash();
  const valid = await argon2.verify(hashToVerify, input.password).catch(() => false);

  if (!user || !valid) {
    throw new UnauthorizedError('Invalid email or password.');
  }

  // Rotate session ID on login: delete any previous session cookie record and issue a fresh token.
  const previousTokenHash = input.previousRawToken
    ? hashSessionToken(input.previousRawToken)
    : null;
  const rawToken = generateRawSessionToken();
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_MS);

  await createSession({
    userId: user.id,
    tokenHash,
    expiresAt,
    previousTokenHash,
  });

  return {
    user: toUserDTO(user),
    rawToken,
    csrfToken: deriveCsrfToken(tokenHash),
    expiresAt,
  };
}

export async function logoutSession(rawToken?: string): Promise<void> {
  if (!rawToken) {
    return;
  }
  const tokenHash = hashSessionToken(rawToken);
  await deleteSessionByTokenHash(tokenHash);
}

export async function resolveActiveSession(rawToken: string): Promise<{
  user: UserDTO;
  tokenHash: string;
  csrfToken: string;
} | null> {
  if (!rawToken || rawToken.length < 16) {
    return null;
  }

  const tokenHash = hashSessionToken(rawToken);
  const record = await findActiveSessionByTokenHash(tokenHash);
  if (!record) {
    return null;
  }

  if (Date.now() - record.lastSeenAt.getTime() > SESSION_TOUCH_INTERVAL_MS) {
    void touchSessionLastSeen(record.id).catch(() => undefined);
  }

  return {
    user: toUserDTO(record.user),
    tokenHash,
    csrfToken: deriveCsrfToken(tokenHash),
  };
}
