import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";

import { ApiError } from "../app/api-error.js";
import type { ApiServices } from "../app/services.js";
import type { AppEnvironment } from "../config/env.js";
import { hashPassword, verifyPassword } from "../security/password.js";
import {
  createSessionToken,
  expiredSessionCookie,
  hashSessionToken,
  readCookie,
  SESSION_COOKIE,
  SESSION_TTL_MS,
  sessionCookie,
} from "../security/session.js";

const credentialsSchema = z.object({
  email: z.string().trim().email().max(320),
  password: z.string().min(12).max(200),
});

const registrationSchema = credentialsSchema.extend({
  displayName: z.string().trim().min(1).max(120).optional(),
});

export interface AuthenticatedUser {
  id: string;
  email: string;
  displayName: string | null;
}

function tokenFromRequest(request: FastifyRequest): string | undefined {
  return readCookie(request.headers.cookie, SESSION_COOKIE);
}

export async function authenticate(
  request: FastifyRequest,
  services: ApiServices,
): Promise<AuthenticatedUser> {
  const token = tokenFromRequest(request);
  if (token === undefined) {
    throw new ApiError(401, "AUTHENTICATION_REQUIRED", "Sign in to continue.");
  }
  const session = await services.auth.findActiveSession(hashSessionToken(token));
  if (session === undefined) {
    throw new ApiError(401, "SESSION_INVALID", "Your session has expired. Sign in again.");
  }
  return session.user;
}

function userResponse(user: AuthenticatedUser): {
  user: { id: string; email: string; displayName?: string };
} {
  return {
    user: {
      id: user.id,
      email: user.email,
      ...(user.displayName === null ? {} : { displayName: user.displayName }),
    },
  };
}

async function issueSession(
  services: ApiServices,
  userId: string,
): Promise<{ cookieToken: string }> {
  const cookieToken = createSessionToken();
  await services.auth.createSession({
    userId,
    tokenHash: hashSessionToken(cookieToken),
    expiresAt: new Date(Date.now() + SESSION_TTL_MS),
  });
  return { cookieToken };
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

export function registerAuthRoutes(
  app: FastifyInstance,
  services: ApiServices,
  environment: AppEnvironment,
): void {
  const production = environment.NODE_ENV === "production";

  app.post("/api/v1/auth/register", async (request, reply) => {
    const input = registrationSchema.parse(request.body);
    const email = input.email.toLocaleLowerCase("en-US");
    if ((await services.auth.findUserByEmail(email)) !== undefined) {
      throw new ApiError(409, "EMAIL_ALREADY_REGISTERED", "An account already uses this email.");
    }

    let user;
    try {
      user = await services.auth.createUser({
        email,
        passwordHash: await hashPassword(input.password),
        ...(input.displayName === undefined ? {} : { displayName: input.displayName }),
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ApiError(409, "EMAIL_ALREADY_REGISTERED", "An account already uses this email.");
      }
      throw error;
    }
    const { cookieToken } = await issueSession(services, user.id);
    return reply
      .header("set-cookie", sessionCookie(cookieToken, production))
      .status(201)
      .send(userResponse(user));
  });

  app.post("/api/v1/auth/login", async (request, reply) => {
    const input = credentialsSchema.parse(request.body);
    const user = await services.auth.findUserByEmail(input.email);
    if (user === undefined || !(await verifyPassword(input.password, user.passwordHash))) {
      throw new ApiError(401, "INVALID_CREDENTIALS", "The email or password is incorrect.");
    }
    const { cookieToken } = await issueSession(services, user.id);
    return reply
      .header("set-cookie", sessionCookie(cookieToken, production))
      .send(userResponse(user));
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const token = tokenFromRequest(request);
    if (token !== undefined) await services.auth.revokeSession(hashSessionToken(token));
    return reply.header("set-cookie", expiredSessionCookie(production)).status(204).send();
  });

  app.get("/api/v1/auth/me", async (request) =>
    userResponse(await authenticate(request, services)),
  );
}
