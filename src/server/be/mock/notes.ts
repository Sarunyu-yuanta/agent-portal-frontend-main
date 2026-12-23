/**
 * Mock upstream: the IC's notes (`/v1/notes`), held in process per employee.
 *
 * Each IC starts with the demo note mock mode shows (`MOCK_SEED_NOTES`), as
 * the Upstream contract shapes it: a date-only `reminderDate`, no author or
 * created time (decision log 2026-12-14). Notes live until the server restarts.
 */

import type { Up } from "@/server/contract";
import { mockClients } from "@/mocks/mock-data";
import { MOCK_SEED_NOTES } from "@/mocks/notes-mock-data";
import { requireAccessToken } from "./auth";
import { mockTable, resetMockTable } from "./db";
import { cursorPage, noContent, ok, problem, type MockContext, type MockRoutes } from "./router";

type Note = Up<"Note">;

const BANGKOK_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Bangkok" });
const IN_BOOK = new Set(mockClients.map((c) => c.id));
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TITLE_MAX = 200;
const BODY_MAX = 10_000;

type Book = {
  notes: Map<string, Note>;
  /** Ids deleted before — a repeat DELETE is 204 (contract), an unknown id 404. */
  deleted: Set<string>;
  /** `Idempotency-Key` → the note that create made (a retried POST gets it back). */
  created: Map<string, string>;
};

/** employeeId → that IC's notes; `seq` numbers new notes. Kept in the Mock DB. */
const notesTable = mockTable("notes", () => ({ books: new Map<string, Book>(), seq: 0 }));

function bookOf(employeeId: string): Book {
  const { books } = notesTable();
  let book = books.get(employeeId);
  if (!book) {
    const notes = new Map<string, Note>(
      MOCK_SEED_NOTES.map((seed, i) => {
        const id = `nt-demo${String(i + 1).padStart(2, "0")}`;
        const note: Note = {
          id,
          clientIds: seed.clientIds,
          title: seed.title,
          body: seed.body,
          reminderDate: seed.reminderAt ? BANGKOK_DAY.format(new Date(seed.reminderAt)) : null,
          updatedAt: seed.updatedAt,
        };
        return [id, note];
      }),
    );
    book = { notes, deleted: new Set(), created: new Map() };
    books.set(employeeId, book);
  }
  return book;
}

/** Tests only: every IC back to the seed. */
export function resetMockNotesForTests() {
  resetMockTable("notes");
}

function invalid(ctx: MockContext, field: string, code: string, message: string) {
  return problem(400, "VALIDATION_FAILED", "Validation failed", ctx.requestId, {
    errors: [{ field, code, message }],
  });
}

/** Checks the fields a create or patch carries; throws the contract's error for the first bad one. */
function checkFields(ctx: MockContext, body: Partial<Up<"CreateNoteRequest">>) {
  if (body.clientIds !== undefined) {
    if (!Array.isArray(body.clientIds) || body.clientIds.some((id) => typeof id !== "string")) {
      throw invalid(ctx, "clientIds", "INVALID", "clientIds must be a list of client ids");
    }
    const outside = body.clientIds.find((id) => !IN_BOOK.has(id));
    if (outside) {
      throw problem(403, "CLIENT_NOT_IN_BOOK", "Forbidden", ctx.requestId, {
        detail: `Client ${outside} is not in your book.`,
      });
    }
  }
  if (body.title !== undefined && body.title !== null) {
    if (typeof body.title !== "string" || body.title.length > TITLE_MAX) {
      throw invalid(
        ctx,
        "title",
        "INVALID",
        `title must be text of at most ${TITLE_MAX} characters`,
      );
    }
  }
  if (body.body !== undefined) {
    if (typeof body.body !== "string" || body.body.length > BODY_MAX) {
      throw invalid(ctx, "body", "INVALID", `body must be text of at most ${BODY_MAX} characters`);
    }
  }
  if (body.reminderDate !== undefined && body.reminderDate !== null) {
    if (typeof body.reminderDate !== "string" || !DATE.test(body.reminderDate)) {
      throw invalid(ctx, "reminderDate", "INVALID", "reminderDate must be YYYY-MM-DD");
    }
  }
}

function checkNotEmpty(ctx: MockContext, note: Pick<Note, "title" | "body">) {
  if (!note.title?.trim() && !note.body.trim()) {
    throw problem(422, "NOTE_EMPTY", "Unprocessable entity", ctx.requestId, {
      detail: "A note needs a title or some text.",
    });
  }
}

function noteOf(ctx: MockContext, book: Book): Note {
  const note = book.notes.get(ctx.params.noteId ?? "");
  if (!note) throw problem(404, "NOTE_NOT_FOUND", "Not found", ctx.requestId);
  return note;
}

const body = (ctx: MockContext) =>
  (ctx.body && typeof ctx.body === "object" ? ctx.body : {}) as Partial<Up<"CreateNoteRequest">>;

export const noteRoutes: MockRoutes = {
  "GET /notes": (ctx) => {
    const book = bookOf(requireAccessToken(ctx));
    const q = ctx.query ?? {};
    for (const field of ["reminderFrom", "reminderTo"] as const) {
      if (q[field] !== undefined && !DATE.test(String(q[field]))) {
        throw invalid(ctx, field, "INVALID", `${field} must be YYYY-MM-DD`);
      }
    }
    const clientId = q.clientId === undefined ? undefined : String(q.clientId);
    const from = q.reminderFrom === undefined ? undefined : String(q.reminderFrom);
    const to = q.reminderTo === undefined ? undefined : String(q.reminderTo);
    const rows = [...book.notes.values()]
      .filter((n) => !clientId || n.clientIds.includes(clientId))
      .filter(
        (n) =>
          (!from && !to) ||
          (n.reminderDate != null &&
            (!from || n.reminderDate >= from) &&
            (!to || n.reminderDate <= to)),
      )
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    const list: Up<"NotePage"> = cursorPage(rows, ctx.query, ctx.requestId);
    return ok(list);
  },

  "POST /notes": (ctx) => {
    const book = bookOf(requireAccessToken(ctx));
    const replay = ctx.idempotencyKey ? book.created.get(ctx.idempotencyKey) : undefined;
    const earlier = replay ? book.notes.get(replay) : undefined;
    if (earlier) return ok(earlier, 201);

    const given = body(ctx);
    checkFields(ctx, given);
    if (!Array.isArray(given.clientIds)) {
      throw invalid(ctx, "clientIds", "REQUIRED", "clientIds is required");
    }
    if (typeof given.body !== "string") throw invalid(ctx, "body", "REQUIRED", "body is required");
    const note: Note = {
      id: `nt-${(++notesTable().seq).toString(16).padStart(6, "0")}`,
      clientIds: given.clientIds,
      title: given.title?.trim() ? given.title : null,
      body: given.body,
      reminderDate: given.reminderDate ?? null,
      updatedAt: new Date().toISOString(),
    };
    checkNotEmpty(ctx, note);
    book.notes.set(note.id, note);
    if (ctx.idempotencyKey) book.created.set(ctx.idempotencyKey, note.id);
    return ok(note, 201);
  },

  "PATCH /notes/{noteId}": (ctx) => {
    const book = bookOf(requireAccessToken(ctx));
    const note = noteOf(ctx, book);
    const patch = body(ctx);
    checkFields(ctx, patch);
    const next: Note = {
      ...note,
      ...(patch.clientIds !== undefined && { clientIds: patch.clientIds }),
      ...(patch.title !== undefined && { title: patch.title?.trim() ? patch.title : null }),
      ...(patch.body !== undefined && { body: patch.body }),
      ...(patch.reminderDate !== undefined && { reminderDate: patch.reminderDate }),
      updatedAt: new Date().toISOString(),
    };
    checkNotEmpty(ctx, next);
    book.notes.set(next.id, next);
    return ok(next);
  },

  "DELETE /notes/{noteId}": (ctx) => {
    const book = bookOf(requireAccessToken(ctx));
    const id = ctx.params.noteId ?? "";
    if (book.notes.delete(id)) {
      book.deleted.add(id);
      return noContent();
    }
    if (book.deleted.has(id)) return noContent();
    throw problem(404, "NOTE_NOT_FOUND", "Not found", ctx.requestId);
  },
};
