import { bffRoute, noContent, readJson } from "@/server/bff/handler";
import { validationFailed } from "@/server/bff/problem";
import type { PasswordResetRequest } from "@/server/bff/sign-in-types";

/** Request a reset email (BFF contract `requestPasswordReset`) — always 202, no account enumeration. */
export const POST = bffRoute(
  async ({ request, upstream }) => {
    const { email } = await readJson<PasswordResetRequest>(request);
    if (typeof email !== "string" || !email.includes("@")) {
      throw validationFailed("email", "INVALID_FORMAT", "email must be an email address");
    }
    await upstream({ method: "POST", path: "/auth/password-reset-requests", body: { email } });
    return noContent({ status: 202 });
  },
  { auth: false },
);
