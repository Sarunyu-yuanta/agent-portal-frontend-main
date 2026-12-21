import type { Up } from "@/server/contract";
import { bffRoute, json, noContent, readJson } from "@/server/bff/handler";
import { deleteNote, updateNote } from "@/server/bff/notes";

type Params = { noteId: string };

/** Save part of a note (BFF contract `updateNote`). */
export const PATCH = bffRoute<Params>(async ({ request, params, upstream }) => {
  const body = await readJson<Up<"UpdateNoteRequest">>(request);
  return json(await updateNote(upstream, params.noteId, body));
});

/** Delete a note (BFF contract `deleteNote`). */
export const DELETE = bffRoute<Params>(async ({ params, upstream }) => {
  await deleteNote(upstream, params.noteId);
  return noContent();
});
