import type { Up } from "@/server/contract";
import { bffRoute, json, readJson } from "@/server/bff/handler";
import { createNote, listNotes } from "@/server/bff/notes";
import { idempotencyKey } from "@/server/bff/orders";

/** The IC's notes (BFF contract `listNotes`). */
export const GET = bffRoute(async ({ request, upstream }) =>
  json(await listNotes(upstream, new URL(request.url).searchParams)),
);

/** Create a note (BFF contract `createNote`). */
export const POST = bffRoute(async ({ request, upstream }) => {
  const body = await readJson<Up<"CreateNoteRequest">>(request);
  return json(await createNote(upstream, body, idempotencyKey(request)), { status: 201 });
});
