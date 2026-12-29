import type { Session, User } from '@prisma/client';
import { prisma } from '../config';

export type SessionWithUser = Session & { user: User };

export async function findUserByEmail(email: string): Promise<User | null> {
  return prisma.user.findUnique({ where: { email } });
}

export async function findUserById(id: string): Promise<User | null> {
  return prisma.user.findUnique({ where: { id } });
}

export async function createUserWithSession(input: {
  name: string;
  email: string;
  passwordHash: string;
  tokenHash: string;
  expiresAt: Date;
}): Promise<{ user: User; session: Session }> {
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: input.passwordHash,
      },
    });
    const session = await tx.session.create({
      data: {
        userId: user.id,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });
    return { user, session };
  });
}

export async function createSession(input: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  previousTokenHash?: string | null;
}): Promise<Session> {
  return prisma.$transaction(async (tx) => {
    if (input.previousTokenHash) {
      await tx.session.deleteMany({ where: { tokenHash: input.previousTokenHash } });
    }
    return tx.session.create({
      data: {
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
      },
    });
  });
}

export async function findActiveSessionByTokenHash(
  tokenHash: string,
): Promise<SessionWithUser | null> {
  return prisma.session.findFirst({
    where: {
      tokenHash,
      expiresAt: { gt: new Date() },
    },
    include: { user: true },
  });
}

export async function touchSessionLastSeen(sessionId: string): Promise<void> {
  await prisma.session.update({
    where: { id: sessionId },
    data: { lastSeenAt: new Date() },
  });
}

export async function deleteSessionByTokenHash(tokenHash: string): Promise<void> {
  await prisma.session.deleteMany({ where: { tokenHash } });
}

export async function deleteExpiredSessions(): Promise<number> {
  const result = await prisma.session.deleteMany({
    where: { expiresAt: { lte: new Date() } },
  });
  return result.count;
}
