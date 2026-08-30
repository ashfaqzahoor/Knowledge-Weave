import { and, eq, gt, sql } from "drizzle-orm";

import type { Database } from "../client.js";
import { userSessions, users, type User } from "../schema/index.js";

export interface CreateUserInput {
  email: string;
  passwordHash: string;
  displayName?: string;
}

export interface AuthenticatedSession {
  sessionId: string;
  user: Pick<User, "id" | "email" | "displayName">;
  expiresAt: Date;
}

export class AuthRepository {
  public constructor(private readonly database: Database) {}

  public async createUser(input: CreateUserInput): Promise<User> {
    const [user] = await this.database.insert(users).values(input).returning();
    if (user === undefined) throw new Error("User insert did not return a row.");
    return user;
  }

  public async findUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await this.database
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.trim().toLocaleLowerCase("en-US")))
      .limit(1);
    return user;
  }

  public async createSession(input: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }): Promise<void> {
    await this.database.insert(userSessions).values(input);
  }

  public async findActiveSession(
    tokenHash: string,
    now = new Date(),
  ): Promise<AuthenticatedSession | undefined> {
    const [result] = await this.database
      .select({
        sessionId: userSessions.id,
        userId: users.id,
        email: users.email,
        displayName: users.displayName,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .innerJoin(users, eq(userSessions.userId, users.id))
      .where(and(eq(userSessions.tokenHash, tokenHash), gt(userSessions.expiresAt, now)))
      .limit(1);
    if (result === undefined) return undefined;

    await this.database
      .update(userSessions)
      .set({ lastUsedAt: now })
      .where(eq(userSessions.id, result.sessionId));
    return {
      sessionId: result.sessionId,
      user: { id: result.userId, email: result.email, displayName: result.displayName },
      expiresAt: result.expiresAt,
    };
  }

  public async revokeSession(tokenHash: string): Promise<void> {
    await this.database.delete(userSessions).where(eq(userSessions.tokenHash, tokenHash));
  }

  public async deleteExpiredSessions(now = new Date()): Promise<number> {
    const removed = await this.database
      .delete(userSessions)
      .where(sql`${userSessions.expiresAt} <= ${now}`)
      .returning({ id: userSessions.id });
    return removed.length;
  }
}
