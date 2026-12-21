/**
 * Notes (BFF contract tag Notes): the upstream `/v1/notes` passed through. The
 * list is read to the end, so the Notes sidebar can search and split its tabs
 * in the browser (decision log 2026-12-14: one page, `page.total` set).
 */

import type { Bff, Up } from "@/server/contract";
import type { UpstreamCall } from "./handler";
import { readAllPages } from "./clients";
import { validationFailed } from "./problem";

const seg = encodeURIComponent;

/** Only the fields the contract names, so nothing else reaches the backend. */
function pick<T extends object>(body: Partial<T>, fields: readonly (keyof T)[]): Partial<T> {
  return Object.fromEntries(
    fields.filter((f) => body[f] !== undefined).map((f) => [f, body[f]]),
  ) as Partial<T>;
}

const NOTE_FIELDS = ["clientIds", "title", "body", "reminderDate"] as const;

/** `GET /api/v1/notes` — the IC's notes, newest first: all of them unless `limit` is given. */
export async function listNotes(
  upstream: UpstreamCall,
  search: URLSearchParams,
): Promise<Bff<"NotePage">> {
  const query: Record<string, string> = {};
  for (const name of ["clientId", "reminderFrom", "reminderTo"]) {
    const value = search.get(name);
    if (value) query[name] = value;
  }
  // With `limit`: that one page, as the backend sends it. Without: every note.
  const limit = search.get("limit");
  if (limit) {
    const cursor = search.get("cursor");
    return upstream<Up<"NotePage">>({
      method: "GET",
      path: "/notes",
      query: { ...query, limit, ...(cursor && { cursor }) },
    });
  }
  const data = await readAllPages<Up<"Note">>(upstream, "/notes", query);
  return { data, page: { nextCursor: null, total: data.length } };
}

/** `POST /api/v1/notes`. */
export async function createNote(
  upstream: UpstreamCall,
  body: Partial<Up<"CreateNoteRequest">>,
  idempotencyKey: string,
): Promise<Bff<"Note">> {
  if (!Array.isArray(body.clientIds))
    throw validationFailed("clientIds", "REQUIRED", "give clientIds");
  if (typeof body.body !== "string") throw validationFailed("body", "REQUIRED", "give body");
  return upstream<Up<"Note">>({
    method: "POST",
    path: "/notes",
    idempotencyKey,
    body: pick(body, NOTE_FIELDS),
  });
}

/** `PATCH /api/v1/notes/{noteId}` — a merge patch, passed on as one. */
export async function updateNote(
  upstream: UpstreamCall,
  noteId: string,
  body: Partial<Up<"UpdateNoteRequest">>,
): Promise<Bff<"Note">> {
  return upstream<Up<"Note">>({
    method: "PATCH",
    path: `/notes/${seg(noteId)}`,
    headers: { "Content-Type": "application/merge-patch+json" },
    body: pick(body, NOTE_FIELDS),
  });
}

/** `DELETE /api/v1/notes/{noteId}`. */
export async function deleteNote(upstream: UpstreamCall, noteId: string): Promise<void> {
  await upstream<unknown>({ method: "DELETE", path: `/notes/${seg(noteId)}` });
}
