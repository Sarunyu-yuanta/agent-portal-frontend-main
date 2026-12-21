/**
 * Authentication commands. In `http` mode they go to the BFF, which keeps the
 * backend tokens server-side and answers with an HttpOnly `ic_session` cookie.
 */

import { apiFetch } from "@/lib/api/http";
import { problemCode } from "@/lib/api/errors";
import { defineMutation } from "@/lib/api/mutation";

/** Why a sign-in was refused. Anything else is treated as the connection failing. */
export class SignInError extends Error {
  constructor(readonly reason: "credentials" | "locked") {
    super(reason);
    this.name = "SignInError";
  }
}

/** The reset link can't be used — expired, already used, or not a real token. */
export class ResetLinkError extends Error {
  constructor() {
    super("reset link invalid");
    this.name = "ResetLinkError";
  }
}

export type Credentials = { identifier: string; password: string };

/**
 * How long the stand-in credential check takes, so the pending splash gets a
 * realistic dwell. A slow real backend keeps the splash up as long as it needs.
 */
const MOCK_AUTH_DELAY_MS = 2000;

/** Rejects with {@link SignInError} when the credentials are refused. */
export const signIn = defineMutation({
  mock: (_credentials: Credentials) =>
    new Promise<void>((resolve) => setTimeout(resolve, MOCK_AUTH_DELAY_MS)),
  http: async ({ identifier, password }: Credentials) => {
    try {
      await apiFetch("/session", {
        method: "POST",
        body: { employeeId: identifier, password },
      });
    } catch (error) {
      const code = problemCode(error);
      // A disabled account reads as a wrong password: the form must not reveal
      // that the employee id exists (contracts/auth-session.md).
      if (code === "AUTH_INVALID_CREDENTIALS" || code === "AUTH_ACCOUNT_DISABLED") {
        throw new SignInError("credentials");
      }
      if (code === "AUTH_ACCOUNT_LOCKED") throw new SignInError("locked");
      throw error;
    }
  },
});

/** Ends the session (idempotent). The mock has none to end. */
export const signOut = defineMutation({
  mock: () => Promise.resolve(),
  http: async () => {
    await apiFetch("/session", { method: "DELETE" });
  },
});

/**
 * Requests a reset link. Must answer the same whether or not the email is on
 * file (the confirmation copy is worded for that); rejects only on failure.
 */
export const requestPasswordReset = defineMutation({
  mock: (_email: string) => Promise.resolve(),
  http: async (email: string) => {
    await apiFetch("/password-reset-requests", { method: "POST", body: { email } });
  },
});

/** Sets the new password. Rejects with {@link ResetLinkError} for a bad `token`. */
export const resetPassword = defineMutation({
  mock: (_token: string, _password: string) => Promise.resolve(),
  http: async (token: string, password: string) => {
    try {
      await apiFetch("/password-resets", {
        method: "POST",
        body: { token, newPassword: password },
      });
    } catch (error) {
      if (problemCode(error) === "RESET_TOKEN_INVALID") throw new ResetLinkError();
      throw error;
    }
  },
});
