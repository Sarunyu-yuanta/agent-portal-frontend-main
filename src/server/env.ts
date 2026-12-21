import "server-only";
import { z } from "zod";

/**
 * Server-only configuration of the BFF (src/server, src/app/api/v1).
 *
 * Never `NEXT_PUBLIC_*`: these hold the backend address and the webhook
 * secrets, which must not reach the browser bundle. Read lazily (first call),
 * so `next build` and tests do not need them set. See `.env.example`.
 */
const schema = z
  .object({
    /**
     * `mock` answers every upstream call from fictional data shaped like the
     * Upstream contract (src/server/be/mock) — the BFF works before the backend
     * exists. `http` calls `UPSTREAM_BASE_URL`.
     */
    UPSTREAM_MODE: z.enum(["mock", "http"]).default("mock"),
    /** Backend base URL including `/v1`, e.g. `https://backend.internal/v1`. */
    UPSTREAM_BASE_URL: z.url().optional(),
    /** Per upstream call (conventions §10 — BFF timeout 8 s). */
    UPSTREAM_TIMEOUT_MS: z.coerce.number().int().positive().default(8_000),
    /**
     * HMAC secrets for `POST /api/v1/webhooks/backend`, comma-separated. Two
     * are accepted at once while a secret is being rotated (conventions §12).
     */
    WEBHOOK_SECRETS: z
      .string()
      .optional()
      .transform((v) =>
        (v ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    /**
     * Origin(s) allowed to make state-changing requests (CSRF check, conventions
     * §7), comma-separated. Unset: the request's own host is the only origin.
     */
    PORTAL_ORIGIN: z
      .string()
      .optional()
      .transform((v) =>
        (v ?? "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  })
  .superRefine((value, ctx) => {
    if (value.UPSTREAM_MODE === "http" && !value.UPSTREAM_BASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["UPSTREAM_BASE_URL"],
        message: "required when UPSTREAM_MODE=http",
      });
    }
  });

export type ServerEnv = {
  upstreamMode: "mock" | "http";
  upstreamBaseUrl: string;
  upstreamTimeoutMs: number;
  webhookSecrets: readonly string[];
  portalOrigins: readonly string[];
  /** `Secure` on the session cookie — off only for plain-http local dev. */
  secureCookies: boolean;
};

let cached: ServerEnv | undefined;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid BFF configuration:\n${z.prettifyError(parsed.error)}`);
  }
  const v = parsed.data;
  cached = {
    upstreamMode: v.UPSTREAM_MODE,
    upstreamBaseUrl: v.UPSTREAM_BASE_URL ?? "",
    upstreamTimeoutMs: v.UPSTREAM_TIMEOUT_MS,
    webhookSecrets: v.WEBHOOK_SECRETS,
    portalOrigins: v.PORTAL_ORIGIN,
    secureCookies: v.NODE_ENV === "production",
  };
  return cached;
}

/** Tests only: forget the cached configuration after changing `process.env`. */
export function resetServerEnvForTests() {
  cached = undefined;
}
