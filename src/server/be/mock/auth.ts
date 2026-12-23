/**
 * Mock backend — Auth & Me (`/v1/auth/*`, `/v1/me`). Fictional; see
 * docs/api/openapi/upstream/paths/auth.yaml for the real contract.
 *
 * Credentials for trying the error paths (any other pair signs in):
 * - password `wrong-password`  → 401 AUTH_INVALID_CREDENTIALS
 * - employee ID `999423`       → 423 AUTH_ACCOUNT_LOCKED
 * - reset token `expired`      → 400 RESET_TOKEN_INVALID
 */

import { randomBytes } from "node:crypto";
import type { Up } from "@/server/contract";
import { MOCK_CURRENT_IC } from "@/mocks/session";
import { mockTable } from "./db";
import { noContent, ok, problem, type MockContext, type MockRoutes } from "./router";
import type {
  LogoutRequest,
  PasswordReset,
  PasswordResetRequest,
  RefreshRequest,
  TokenRequest,
  TokenResponse,
} from "@/server/bff/sign-in-types";

export const MOCK_WRONG_PASSWORD = "wrong-password";
export const MOCK_LOCKED_EMPLOYEE_ID = "999423";
export const MOCK_EXPIRED_RESET_TOKEN = "expired";

/** Same lifetimes as the proposal in Q-AU-04. */
export const ACCESS_TTL_SECONDS = 900;
export const REFRESH_TTL_SECONDS = 28_800;

type Grant = { employeeId: string; expiresAt: number };

/** Tokens this mock has issued (fictional). Kept in the Mock DB so a restart keeps sign-ins. */
const tokensTable = mockTable("auth-tokens", () => ({
  access: new Map<string, Grant>(),
  refresh: new Map<string, Grant>(),
}));

function token(prefix: string) {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

function issue(employeeId: string): TokenResponse {
  const now = Date.now();
  const accessToken = token("mock_at");
  const refreshToken = token("mock_rt");
  tokensTable().access.set(accessToken, { employeeId, expiresAt: now + ACCESS_TTL_SECONDS * 1000 });
  tokensTable().refresh.set(refreshToken, {
    employeeId,
    expiresAt: now + REFRESH_TTL_SECONDS * 1000,
  });
  return {
    accessToken,
    tokenType: "Bearer",
    expiresIn: ACCESS_TTL_SECONDS,
    refreshToken,
    refreshExpiresIn: REFRESH_TTL_SECONDS,
  };
}

/**
 * A fixed token for trying the mock by hand (Swagger "Authorize", curl): sign-in
 * is Dev's central system and not in the contract, so Swagger cannot get one.
 * Mock only — the real backend accepts the central system's tokens.
 */
export const MOCK_DEV_TOKEN = "mock-token";
export const MOCK_DEV_EMPLOYEE_ID = "100234";

/** The employee an access token belongs to; 401 `AUTH_TOKEN_EXPIRED` when it is not valid now. */
export function requireAccessToken(ctx: MockContext): string {
  if (ctx.accessToken === MOCK_DEV_TOKEN) return MOCK_DEV_EMPLOYEE_ID;
  const grant = ctx.accessToken ? tokensTable().access.get(ctx.accessToken) : undefined;
  if (!grant || grant.expiresAt <= Date.now()) {
    throw problem(401, "AUTH_TOKEN_EXPIRED", "Unauthorized", ctx.requestId);
  }
  return grant.employeeId;
}

/** Tests only: make an issued access token expire now (to exercise refresh). */
export function expireAccessTokenForTests(accessToken: string) {
  const grant = tokensTable().access.get(accessToken);
  if (grant) grant.expiresAt = 0;
}

function body<T>(ctx: MockContext): Partial<T> {
  return (ctx.body ?? {}) as Partial<T>;
}

function validationFailed(ctx: MockContext, field: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code: "REQUIRED", message: `${field} is required` }],
  });
}

/** The one fictional IC every mock dataset is written for (every token belongs to them). */
export const MOCK_IC_ID = "IC-000231";

function mockIc(employeeId: string): Up<"Ic"> {
  return {
    icId: MOCK_IC_ID,
    employeeId,
    displayName: MOCK_CURRENT_IC.name,
    displayNameTh: "ธนากร วัฒนา",
    email: "ic.user@example.com",
    role: { code: "SENIOR_RM", name: MOCK_CURRENT_IC.role },
    branch: { code: "BGN1A01", name: "Bangna Branch" },
    permissions: ["CLIENT_READ", "ORDER_BOOK"],
  };
}

export const authRoutes: MockRoutes = {
  "POST /auth/token": (ctx) => {
    const { employeeId, password } = body<TokenRequest>(ctx);
    if (!employeeId) throw validationFailed(ctx, "employeeId");
    if (!password) throw validationFailed(ctx, "password");
    if (employeeId === MOCK_LOCKED_EMPLOYEE_ID) {
      throw problem(423, "AUTH_ACCOUNT_LOCKED", "Account locked", ctx.requestId);
    }
    if (password === MOCK_WRONG_PASSWORD) {
      throw problem(401, "AUTH_INVALID_CREDENTIALS", "Invalid credentials", ctx.requestId, {
        detail: "Employee ID or password is incorrect.",
      });
    }
    return ok(issue(employeeId));
  },

  "POST /auth/token/refresh": (ctx) => {
    const { refreshToken } = body<RefreshRequest>(ctx);
    const grant = refreshToken ? tokensTable().refresh.get(refreshToken) : undefined;
    if (!refreshToken || !grant || grant.expiresAt <= Date.now()) {
      throw problem(401, "AUTH_REFRESH_TOKEN_INVALID", "Unauthorized", ctx.requestId);
    }
    // Rotates: the old refresh token stops working.
    tokensTable().refresh.delete(refreshToken);
    return ok(issue(grant.employeeId));
  },

  "POST /auth/logout": (ctx) => {
    const { refreshToken } = body<LogoutRequest>(ctx);
    if (refreshToken) tokensTable().refresh.delete(refreshToken);
    if (ctx.accessToken) tokensTable().access.delete(ctx.accessToken);
    return noContent();
  },

  "POST /auth/password-reset-requests": (ctx) => {
    const { email } = body<PasswordResetRequest>(ctx);
    if (!email) throw validationFailed(ctx, "email");
    return ok(undefined, 202);
  },

  "POST /auth/password-resets": (ctx) => {
    const { token: resetToken, newPassword } = body<PasswordReset>(ctx);
    if (!resetToken) throw validationFailed(ctx, "token");
    if (resetToken === MOCK_EXPIRED_RESET_TOKEN) {
      throw problem(400, "RESET_TOKEN_INVALID", "Reset link invalid", ctx.requestId, {
        detail: "The reset link has expired or was already used.",
      });
    }
    if (!newPassword || newPassword.length < 8) {
      throw problem(422, "PASSWORD_POLICY_VIOLATION", "Password policy violation", ctx.requestId, {
        errors: [
          {
            field: "newPassword",
            code: "TOO_SHORT",
            message: "Password must be at least 8 characters.",
          },
        ],
      });
    }
    return noContent();
  },

  "GET /me": (ctx) => ok(mockIc(requireAccessToken(ctx))),
};
