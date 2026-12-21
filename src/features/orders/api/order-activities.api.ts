/**
 * The bell's order rows from the BFF: `GET /order-activities` (last 30 days,
 * newest first) — what happened on the IC's books while they were away, which
 * the SSE stream alone cannot give a page that has just opened.
 *
 * **Mock mode is not served from here**: the bell derives the same three
 * moments from the order store (`hooks/use-order-notification-feed`).
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";

const activitySchema = z.object({
  id: z.string(),
  type: z.enum(["REQUIREMENT_COMPLETED", "ORDER_SETTLED", "BASKET_FULL"]),
  occurredAt: z.string(),
  productId: z.string(),
  productName: z.string(),
  clientId: z.string().nullable(),
  clientName: z.string().nullable(),
  requirementKeys: z.array(z.enum(["KYC", "WEALTH", "ACKNOWLEDGE", "RISK_PROFILE"])),
  order: z
    .object({
      orderId: z.string(),
      status: z.enum(["SENT", "PROCESSING", "COMPLETED", "REJECTED"]),
      backendRef: z.string().nullable(),
    })
    .nullable(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
});

const activityListSchema = z.object({ data: z.array(activitySchema) });

export type OrderActivity = z.infer<typeof activitySchema>;
type OrderActivityList = z.infer<typeof activityListSchema>;

export const orderActivitiesEndpoint = defineEndpoint("order-activities", {
  // Served by the order store in mock mode — see the module note.
  mock: (): OrderActivityList => ({ data: [] }),
  http: (signal) => apiFetch("/order-activities", { schema: activityListSchema, signal }),
});
