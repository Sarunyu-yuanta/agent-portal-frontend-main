/**
 * Sign-in shapes the portal still uses but no contract describes.
 *
 * Sign-in moves to Dev's central authentication system (decision 2026-12-23),
 * so the login, token, sign-out and password-reset operations left both
 * OpenAPI specs (`docs/api/contracts/auth-session.md`). Until that system's
 * flow is known, the portal keeps its stand-in: the mock upstream's `/auth/*`
 * and the BFF's `/session`, typed here instead of from the contracts.
 * `GET /v1/me` stays in the Upstream contract (`Up<"Ic">`).
 */

// ── BFF ⇄ upstream (mock) ───────────────────────────────────────────────────

export type TokenRequest = { employeeId: string; password: string };

export type TokenResponse = {
  accessToken: string;
  tokenType: "Bearer";
  /** Seconds. */
  expiresIn: number;
  refreshToken: string;
  /** Seconds. */
  refreshExpiresIn: number;
};

export type RefreshRequest = { refreshToken: string };

export type LogoutRequest = { refreshToken: string };

export type PasswordResetRequest = { email: string };

export type PasswordReset = { token: string; newPassword: string };

// ── browser ⇄ BFF ───────────────────────────────────────────────────────────

export type SignInRequest = { employeeId: string; password: string };

/** The signed-in IC as the header and `useCurrentIc()` show them. */
export type CurrentIc = {
  name: string;
  nameTh?: string | null;
  role: string;
  team: string;
  initials: string;
  permissions?: string[];
};

/** `POST /session` and `GET /session/me`. */
export type SessionView = { ic: CurrentIc; expiresAt: string };
