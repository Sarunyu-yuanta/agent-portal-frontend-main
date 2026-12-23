import { bffRoute, noContent, readJson } from "@/server/bff/handler";
import { validationFailed } from "@/server/bff/problem";
import type { PasswordReset } from "@/server/bff/sign-in-types";

/** Set a new password with the reset-link token (BFF contract `resetPassword`). */
export const POST = bffRoute(
  async ({ request, upstream }) => {
    const { token, newPassword } = await readJson<PasswordReset>(request);
    if (typeof token !== "string" || !token) {
      throw validationFailed("token", "REQUIRED", "token is required");
    }
    if (typeof newPassword !== "string" || !newPassword) {
      throw validationFailed("newPassword", "REQUIRED", "newPassword is required");
    }
    await upstream({ method: "POST", path: "/auth/password-resets", body: { token, newPassword } });
    return noContent();
  },
  { auth: false },
);
