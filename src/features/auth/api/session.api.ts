import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { MOCK_CURRENT_IC } from "@/mocks/session";
import type { CurrentIc } from "@/types/session";

/** `GET /session/me` — the BFF `Session` (docs/api/openapi/bff). */
const sessionSchema = z.object({
  ic: z.object({
    name: z.string(),
    role: z.string(),
    team: z.string(),
    initials: z.string(),
  }),
  expiresAt: z.string(),
});

/** Who is signed in. The session itself is the HttpOnly `ic_session` cookie. */
export const currentIcEndpoint = defineEndpoint("current-ic", {
  mock: () => MOCK_CURRENT_IC,
  http: async (signal): Promise<CurrentIc> => {
    const { ic } = await apiFetch("/session/me", { schema: sessionSchema, signal });
    return { name: ic.name, role: ic.role, team: ic.team, initials: ic.initials };
  },
});
