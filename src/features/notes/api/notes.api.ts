/**
 * The IC's notes — `GET/POST /notes`, `PATCH/DELETE /notes/{noteId}` in http
 * mode; one demo note held in the browser in mock mode.
 *
 * The screens keep the `Note` they had. The contract's reminder is a day
 * (`reminderDate`, Bangkok); the screens hold it as the 09:00 instant they
 * always set (`reminderAtFromDate`). The contract has no author, created time
 * or "done" flag (decision log 2026-12-14): a note is always the signed-in
 * IC's own, nothing on screen reads its created time, and nothing marks a
 * reminder done.
 */

import { z } from "zod";
import { defineEndpoint } from "@/lib/api/endpoint";
import { apiFetch } from "@/lib/api/http";
import { MOCK_SEED_NOTES } from "@/mocks/notes-mock-data";
import type { Note } from "@/types/note";

const noteSchema = z.object({
  id: z.string(),
  clientIds: z.array(z.string()),
  title: z.string().nullish(),
  body: z.string(),
  reminderDate: z.string().nullish(),
  updatedAt: z.string(),
});

const notePageSchema = z.object({ data: z.array(noteSchema) });

type NoteWire = z.infer<typeof noteSchema>;

/** The fields a note is saved with. */
export type NoteFields = Pick<Note, "clientIds" | "title" | "body" | "reminderAt">;

const BANGKOK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" });

/** A reminder instant → the day the contract stores (Bangkok). */
const reminderDate = (reminderAt: string | null) =>
  reminderAt ? BANGKOK_DAY.format(new Date(reminderAt)) : null;

/** A reminder day → 09:00 Bangkok, the instant `reminderAtFromDate` picks for that day. */
const reminderAt = (day: string | null | undefined) =>
  day ? new Date(`${day}T09:00:00+07:00`).toISOString() : null;

function toNote(wire: NoteWire): Note {
  return {
    id: wire.id,
    clientIds: wire.clientIds,
    title: wire.title ?? null,
    body: wire.body,
    // Notes are private to their author — the signed-in IC. Nothing shows it.
    author: "",
    createdAt: wire.updatedAt,
    updatedAt: wire.updatedAt,
    reminderAt: reminderAt(wire.reminderDate),
    reminderDone: false,
  };
}

/** The note's fields as the contract writes them (a create sends them all). */
export function toNoteBody(note: NoteFields) {
  return {
    clientIds: note.clientIds,
    title: note.title?.trim() ? note.title : null,
    body: note.body,
    reminderDate: reminderDate(note.reminderAt),
  };
}

/** The merge patch from `before` to `after`: only the fields that changed. `null` = nothing to save. */
export function notePatch(before: NoteFields, after: NoteFields) {
  const a = toNoteBody(before);
  const b = toNoteBody(after);
  const patch: Partial<ReturnType<typeof toNoteBody>> = {};
  if (a.clientIds.join() !== b.clientIds.join()) patch.clientIds = b.clientIds;
  if (a.title !== b.title) patch.title = b.title;
  if (a.body !== b.body) patch.body = b.body;
  if (a.reminderDate !== b.reminderDate) patch.reminderDate = b.reminderDate;
  return Object.keys(patch).length ? patch : null;
}

/** The notes the app starts with: the IC's whole list in http mode. */
export const seedNotesEndpoint = defineEndpoint("notes-seed", {
  // TEMPORARY: one demo note (`mocks/notes-mock-data.ts`). To go back to an
  // empty list, make this `() => []` and delete that file.
  mock: () => MOCK_SEED_NOTES,
  http: async (signal) => {
    const { data } = await apiFetch("/notes", { schema: notePageSchema, signal });
    return data.map(toNote);
  },
});

/** `POST /notes`; `key` makes a retried create safe. Resolves to the server's id. */
export async function createNoteRequest(note: NoteFields, key: string): Promise<string> {
  const created = await apiFetch("/notes", {
    method: "POST",
    body: toNoteBody(note),
    headers: { "Idempotency-Key": key },
    schema: noteSchema,
  });
  return created.id;
}

/** `PATCH /notes/{id}` with a merge patch. */
export async function updateNoteRequest(
  id: string,
  patch: NonNullable<ReturnType<typeof notePatch>>,
): Promise<void> {
  await apiFetch(`/notes/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: patch,
    headers: { "Content-Type": "application/merge-patch+json" },
    schema: noteSchema,
  });
}

/** `DELETE /notes/{id}` (deleting twice is fine). */
export async function deleteNoteRequest(id: string): Promise<void> {
  await apiFetch(`/notes/${encodeURIComponent(id)}`, { method: "DELETE" });
}
